/**
 * JS mirror of the database's creator_profile_completeness(mentor_profiles),
 * so the Edit Profile bar can move as fields are filled instead of waiting
 * for a save. The saved score still comes from the DB column (that is what
 * search ranks on and what the prompt banner reads); this exists only to
 * predict it live, and the two agree once the form is saved.
 *
 * If the DB function's criteria change, change them here too — the test
 * encodes all eleven, so it will fail loudly rather than drift quietly.
 */

/** Eleven criteria, each worth the same, per the DB function. */
export const COMPLETENESS_CRITERIA = 11;

const filled = (value) => Boolean(String(value ?? '').trim());
const positive = (value) => Number(value) > 0;

/**
 * @param fields Edit Profile's live form state.
 * @returns 0-100, rounded exactly as the DB rounds it.
 */
export function computeProfileCompleteness(fields = {}) {
  const checks = [
    // From profiles
    filled(fields.avatarUrl),
    filled(fields.phone),
    // From mentor_profiles
    filled(fields.specialization),
    filled(fields.bio),
    (fields.categories || []).length > 0,
    positive(fields.experienceYears),
    positive(fields.pricePerHour),
    (fields.skills || []).length > 0,
    filled(fields.location),
    filled(fields.coverImageUrl),
    // Any one social link or a website counts once, as the DB coalesces them.
    [
      fields.linkedinUrl,
      fields.instagramUrl,
      fields.youtubeUrl,
      fields.xUrl,
      fields.twitterUrl,
      fields.website,
    ].some(filled),
  ];

  const done = checks.filter(Boolean).length;
  return Math.round((100 * done) / COMPLETENESS_CRITERIA);
}
