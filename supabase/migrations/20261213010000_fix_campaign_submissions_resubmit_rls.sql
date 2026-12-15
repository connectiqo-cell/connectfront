-- INSERT ... ON CONFLICT DO UPDATE (used by every resubmission, since the
-- client calls .upsert(..., { onConflict: "application_id" })) always
-- evaluates the INSERT policy's WITH CHECK against the hypothetical new row
-- first, even when a conflict actually routes it through UPDATE instead.
-- A resubmit's payload deliberately omits agreement_accepted_at (consent is
-- asked once, not re-asked per revision — see
-- 20261116000000_add_submission_usage_agreement.sql), so that omitted
-- column evaluates as NULL against the INSERT check even though the
-- existing stored row already has it set, and campaign_submissions_insert_own
-- rejects it with a row-level security violation. This has been silently
-- blocking every revision resubmission since that migration (2026-11-16).

drop policy campaign_submissions_insert_own on public.campaign_submissions;

create policy campaign_submissions_insert_own
  on public.campaign_submissions for insert
  with check (
    creator_id = auth.uid()
    and (
      agreement_accepted_at is not null
      or exists (
        select 1 from public.campaign_submissions existing
        where existing.application_id = application_id
          and existing.agreement_accepted_at is not null
      )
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
