-- Urgent fix: mentor_profiles.bank_account, ifsc, upi_id and
-- account_holder_name were readable by anon (no login required) and by
-- every authenticated user, because the table carried a blanket
-- `GRANT SELECT ON mentor_profiles TO anon, authenticated` with no
-- column-level restriction — the "mentor_profiles_select_public" /
-- "Public read mentor profiles" RLS policies only ever restricted which
-- ROWS are visible (any unfrozen mentor, for the public profile page),
-- never which COLUMNS. 7 mentors have these fields filled in today, all
-- exposed. No client code reads or writes these 4 columns directly — the
-- payout settings page goes through the create-linked-account /
-- get-account-status edge functions (service role, bypasses grants) — so
-- this is safe to lock down with no app-code change.
--
-- Same lesson as the earlier profiles.phone fix: a column-level REVOKE
-- can't subtract one column from a pre-existing table-wide GRANT SELECT —
-- the table grant still wins. The only way to actually exclude columns is
-- to revoke the table-wide grant and re-grant SELECT on an explicit list
-- of the safe, already-public columns.

revoke select on public.mentor_profiles from anon, authenticated;

grant select (
  id, specialization, bio, experience_years, price_per_hour, rating, total_sessions,
  category, unlock_price, cover_image_url, location, website, linkedin_url, twitter_url,
  instagram_url, youtube_url, skills, x_url, mentor_frozen, mentor_frozen_until,
  mentor_freeze_reason, profile_completeness
) on public.mentor_profiles to anon, authenticated;

-- admin_all_mentor_profiles (ALL, is_admin()) already covers admin access to
-- every column including the payout fields, independent of this grant.

-- Dead weight now that mentor_profiles_select_public exists and is strictly
-- narrower (same read access, minus rows belonging to frozen mentors) —
-- removed so there's one row-visibility policy to reason about, not two.
drop policy if exists "Public read mentor profiles" on public.mentor_profiles;
