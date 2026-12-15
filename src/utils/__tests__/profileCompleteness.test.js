import { COMPLETENESS_CRITERIA, computeProfileCompleteness } from '../profileCompleteness';

/** Every criterion the DB function counts, filled. */
const COMPLETE = {
  avatarUrl: 'https://cdn/a.jpg',
  phone: '9876543210',
  specialization: 'Senior Frontend Engineer',
  bio: 'Ten years of shipping web apps.',
  categories: ['Technology'],
  experienceYears: '10',
  pricePerHour: '1500',
  skills: ['React'],
  location: 'Haridwar',
  coverImageUrl: 'https://cdn/c.jpg',
  linkedinUrl: 'https://linkedin.com/in/x',
};

describe('computeProfileCompleteness', () => {
  it('counts eleven criteria', () => {
    expect(COMPLETENESS_CRITERIA).toBe(11);
    expect(computeProfileCompleteness(COMPLETE)).toBe(100);
  });

  it('matches the live database score for a creator missing only phone', () => {
    // Every real creator in the database sits here: 10 of 11, phone absent.
    expect(computeProfileCompleteness({ ...COMPLETE, phone: '' })).toBe(91);
  });

  it('scores an empty profile at zero', () => {
    expect(computeProfileCompleteness({})).toBe(0);
    expect(computeProfileCompleteness()).toBe(0);
  });

  it('treats whitespace as unfilled and zero as unset', () => {
    expect(computeProfileCompleteness({ ...COMPLETE, location: '   ' })).toBe(91);
    expect(computeProfileCompleteness({ ...COMPLETE, pricePerHour: '0' })).toBe(91);
    expect(computeProfileCompleteness({ ...COMPLETE, experienceYears: '' })).toBe(91);
  });

  it('counts any single social link or the website once, never twice', () => {
    const noSocials = {
      ...COMPLETE,
      linkedinUrl: '',
      instagramUrl: '',
      youtubeUrl: '',
      xUrl: '',
      website: '',
    };
    expect(computeProfileCompleteness(noSocials)).toBe(91);
    expect(computeProfileCompleteness({ ...noSocials, website: 'https://me.dev' })).toBe(100);
    expect(
      computeProfileCompleteness({
        ...noSocials,
        website: 'https://me.dev',
        youtubeUrl: 'https://youtube.com/@me',
        xUrl: 'https://x.com/me',
      }),
    ).toBe(100);
  });

  it('rounds every step exactly as Postgres does', () => {
    // round(100.0 * n / 11.0) for n = 0..11, read straight off the database.
    const DB_SCORES = [0, 9, 18, 27, 36, 45, 55, 64, 73, 82, 91, 100];
    const keys = [
      'avatarUrl', 'phone', 'specialization', 'bio', 'categories', 'experienceYears',
      'pricePerHour', 'skills', 'location', 'coverImageUrl', 'linkedinUrl',
    ];
    keys.forEach((_, i) => {
      // Blank the last i + 1 criteria, leaving keys.length - (i + 1) filled.
      const fields = { ...COMPLETE };
      keys.slice(keys.length - (i + 1)).forEach(k => {
        fields[k] = Array.isArray(COMPLETE[k]) ? [] : '';
      });
      expect(computeProfileCompleteness(fields)).toBe(DB_SCORES[keys.length - (i + 1)]);
    });
  });
});
