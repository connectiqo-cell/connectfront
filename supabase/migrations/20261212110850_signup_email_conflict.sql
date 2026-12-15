-- Google sign-in collision guard.
--
-- Google only merges into an existing email/password account when that
-- account's email is already verified. Otherwise Supabase mints a SECOND
-- auth.users row for the same address, and the app would then try to create a
-- second profiles row for an email that already belongs to someone's original
-- account. The app can't see that with a plain select — RLS hides other users'
-- rows — so this answers the one question it needs, SECURITY DEFINER.
--
-- Takes no arguments on purpose: it only ever reports on the caller's OWN
-- email, read from the JWT, so it can't be used to enumerate addresses.
--
-- No deleted_at filter needed: delete_my_account() rewrites a soft-deleted
-- profile's email to deleted-<uid>@connectiqo.invalid, so those rows can never
-- match a real Google address anyway.
CREATE OR REPLACE FUNCTION public.email_taken_by_other_account()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.profiles p
       WHERE p.id <> auth.uid()
         AND lower(p.email) = lower(nullif(auth.jwt() ->> 'email', ''))
     );
$$;

REVOKE ALL ON FUNCTION public.email_taken_by_other_account() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.email_taken_by_other_account() FROM anon;
GRANT EXECUTE ON FUNCTION public.email_taken_by_other_account() TO authenticated;
