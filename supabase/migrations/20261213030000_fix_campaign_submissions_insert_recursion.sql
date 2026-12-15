-- The previous migration's EXISTS subquery queried campaign_submissions from
-- inside a policy defined ON campaign_submissions itself. Postgres has to
-- apply that same policy to filter the subquery's own rows, which means
-- evaluating the policy again to filter the subquery, forever — "infinite
-- recursion detected in policy for relation campaign_submissions". This broke
-- every insert on the table, not just resubmits.
--
-- Standard fix: move the self-check into a SECURITY DEFINER function owned by
-- the same role that owns the table (postgres) — table owners are exempt from
-- RLS by default (campaign_submissions does not have FORCE ROW LEVEL SECURITY
-- set), so a SECURITY DEFINER function it owns bypasses RLS entirely when it
-- queries the table internally, instead of re-triggering the policy.

create or replace function public.campaign_submission_consent_on_record(p_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.campaign_submissions
    where application_id = p_application_id
      and agreement_accepted_at is not null
  );
$$;

revoke all on function public.campaign_submission_consent_on_record(uuid) from public, anon;
grant execute on function public.campaign_submission_consent_on_record(uuid) to authenticated;

drop policy campaign_submissions_insert_own on public.campaign_submissions;

create policy campaign_submissions_insert_own
  on public.campaign_submissions for insert
  with check (
    creator_id = auth.uid()
    and (
      agreement_accepted_at is not null
      or public.campaign_submission_consent_on_record(application_id)
    )
    and exists (
      select 1 from public.campaign_applications a
      join public.campaigns c on c.id = a.campaign_id
      where a.id = application_id
        and a.creator_id = auth.uid()
        and a.status in ('accepted', 'shortlisted')
        and (
          c.submission_deadline is null
          or now() < ((c.submission_deadline::date + interval '1 day') - interval '5 hours 30 minutes')
        )
    )
  );

notify pgrst, 'reload schema';
