-- KAM (Key Account Manager) feature — RECORDING an existing production feature.
--
-- Why this file exists:
--   The KAM tables, functions and policies were applied directly to the
--   production database with no migration file, in any repo. This file writes
--   down what is already live so the feature survives a `db reset`, a restore,
--   or a new staging project. It is idempotent: safe to run against production
--   (no-op) and safe to re-run.
--
-- !! DO NOT change any `TO authenticated` below back to `TO public`. !!
--   `anon` has no EXECUTE grant on is_active_kam_for_company/_campaign.
--   Postgres evaluates EVERY permissive policy on a table, so a `TO public`
--   policy calling those functions makes logged-out queries fail outright with
--   42501 "permission denied for function is_active_kam_for_company" instead
--   of simply matching no rows. That took the public Welcome screen's brand
--   campaign cards offline until the policies were scoped to `authenticated`
--   on 2026-12-12.
--   is_admin() and is_kam() ARE granted to anon, which is why the kam_users /
--   kam_company_assignments policies below can stay `TO public` safely.

-- ---------------------------------------------------------------- tables

-- Staff accounts. id references auth.users: a KAM logs in like any user.
CREATE TABLE IF NOT EXISTS public.kam_users (
  id         uuid        NOT NULL PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name       text        NOT NULL,
  email      text        NOT NULL,
  active     boolean     NOT NULL DEFAULT true,
  created_by uuid        REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS kam_users_email_unique_idx
  ON public.kam_users (lower(email));

-- Which manager handles which brand. company_id is the PRIMARY KEY, so a
-- company has at most ONE manager, while a manager may hold many companies.
CREATE TABLE IF NOT EXISTS public.kam_company_assignments (
  company_id  uuid        NOT NULL PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  kam_id      uuid        NOT NULL REFERENCES public.kam_users(id) ON DELETE CASCADE,
  assigned_by uuid        REFERENCES auth.users(id),
  assigned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS kam_company_assignments_kam_id_idx
  ON public.kam_company_assignments (kam_id);

ALTER TABLE public.kam_users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kam_company_assignments ENABLE ROW LEVEL SECURITY;

-- Review columns on campaign_applications. A brand only sees an application
-- once its KAM has approved it (see campaign_applications_select below).
ALTER TABLE public.campaign_applications
  ADD COLUMN IF NOT EXISTS kam_review_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS kam_reviewed_at   timestamptz,
  ADD COLUMN IF NOT EXISTS kam_reviewed_by   uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'campaign_applications_kam_review_status_check') THEN
    ALTER TABLE public.campaign_applications
      ADD CONSTRAINT campaign_applications_kam_review_status_check
      CHECK (kam_review_status = ANY (ARRAY['pending','approved','rejected']));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'campaign_applications_kam_reviewed_by_fkey') THEN
    ALTER TABLE public.campaign_applications
      ADD CONSTRAINT campaign_applications_kam_reviewed_by_fkey
      FOREIGN KEY (kam_reviewed_by) REFERENCES public.kam_users(id);
  END IF;
END $$;

-- ------------------------------------------------------------- functions
-- SECURITY DEFINER so the policies can read kam_users / kam_company_assignments
-- without those tables' own RLS recursing. search_path pinned.

CREATE OR REPLACE FUNCTION public.is_kam()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.kam_users where id = auth.uid() and active
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_active_kam_for_company(p_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.kam_company_assignments a
    join public.kam_users k on k.id = a.kam_id
    where a.company_id = p_company and a.kam_id = auth.uid() and k.active
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_active_kam_for_campaign(p_campaign uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.campaigns c
    join public.kam_company_assignments a on a.company_id = c.brand_id
    join public.kam_users k on k.id = a.kam_id
    where c.id = p_campaign and a.kam_id = auth.uid() and k.active
  );
$function$;

-- Grants, matching production. anon is deliberately NOT granted the two
-- is_active_kam_for_* functions: see the warning at the top of this file.

GRANT EXECUTE ON FUNCTION public.is_kam()                         TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_kam_for_company(uuid)  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_kam_for_campaign(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------- policies
--
-- Nothing below DROPs a policy. Each one is created only when absent, so this
-- never leaves a table momentarily unprotected. The ALTER POLICY statements at
-- the end re-assert the correct role, which is what repairs the regression if
-- someone has re-run the original `TO public` script.

DO $pol$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('kam_users', 'kam_users_select_own',
       'FOR SELECT TO public USING (id = auth.uid())'),
      ('kam_users', 'admin_all_kam_users',
       'FOR ALL TO public USING (is_admin()) WITH CHECK (is_admin())'),
      ('kam_company_assignments', 'kam_company_assignments_select_own',
       'FOR SELECT TO public USING (kam_id = auth.uid() AND is_kam())'),
      ('kam_company_assignments', 'admin_all_kam_company_assignments',
       'FOR ALL TO public USING (is_admin()) WITH CHECK (is_admin())'),
      -- TO authenticated is REQUIRED on the three below: a KAM is always
      -- logged in, and `public` here breaks the anonymous Welcome screen.
      ('campaigns', 'campaigns_select_by_kam',
       'FOR SELECT TO authenticated USING (is_active_kam_for_company(brand_id))'),
      ('campaign_applications', 'campaign_applications_select',
       'FOR SELECT TO authenticated USING ('
       || 'creator_id = auth.uid() OR is_admin() '
       || 'OR is_active_kam_for_campaign(campaign_id) '
       || 'OR (kam_review_status = ''approved'' AND EXISTS ('
       || 'SELECT 1 FROM public.campaigns c WHERE c.id = campaign_applications.campaign_id '
       || 'AND c.brand_id = auth.uid())))'),
      ('campaign_applications', 'campaign_applications_update_by_kam',
       'FOR UPDATE TO authenticated USING (is_active_kam_for_campaign(campaign_id)) '
       || 'WITH CHECK (is_active_kam_for_campaign(campaign_id))')
    ) AS t(tbl, pol, body)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = r.tbl AND policyname = r.pol
    ) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I %s', r.pol, r.tbl, r.body);
      RAISE NOTICE 'created policy % on %', r.pol, r.tbl;
    END IF;
  END LOOP;
END $pol$;

-- Re-assert the role scoping. Idempotent, and the actual repair if the old
-- `TO public` version of these three has been re-applied by anyone.
ALTER POLICY campaigns_select_by_kam             ON public.campaigns             TO authenticated;
ALTER POLICY campaign_applications_select        ON public.campaign_applications TO authenticated;
ALTER POLICY campaign_applications_update_by_kam ON public.campaign_applications TO authenticated;
