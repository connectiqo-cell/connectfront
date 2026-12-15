-- Corrects the previous migration: the bare `application_id` inside the
-- EXISTS subquery resolved to the subquery's own `existing` alias (the only
-- range table with that column name in scope), not the outer row being
-- inserted — so it actually ran as `existing.application_id =
-- existing.application_id`, an always-true tautology. That accidentally let
-- a genuine first-time insert without consent pass, as long as ANY row
-- anywhere in the whole table had agreement_accepted_at set, which is wrong
-- and a real weakening of the consent requirement. Qualifying with the
-- table's own bare name (left free since the subquery uses the alias
-- `existing`, not the bare table name) correctly binds it to the outer row
-- instead — same pattern already used by the deadline EXISTS subquery below
-- (`a.id = campaign_submissions.application_id`).

drop policy campaign_submissions_insert_own on public.campaign_submissions;

create policy campaign_submissions_insert_own
  on public.campaign_submissions for insert
  with check (
    creator_id = auth.uid()
    and (
      agreement_accepted_at is not null
      or exists (
        select 1 from public.campaign_submissions existing
        where existing.application_id = campaign_submissions.application_id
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
