// earningsApi pulls in the Supabase client, which cannot load under jest;
// buyerIdFromNotes itself touches nothing but the row it is given.
jest.mock("../../lib/supabase", () => ({ supabase: { from: jest.fn() } }));

import { buyerIdFromNotes } from '../earningsApi';

describe('buyerIdFromNotes', () => {
  const ID = 'e7a7740d-ec59-4c33-a8ff-01c6ed947503';

  it.each([
    `Video subscription by learner ${ID} (Google Play purchase)`,
    `Video subscription by learner ${ID} (Apple In-App Purchase)`,
    `Video subscription by learner ${ID} (payment pay_abc)`,
    `Video subscription by learner ${ID} (payment pay_abc, reconciled via webhook)`,
  ])('reads the buyer out of the note each writer produces', notes => {
    expect(buyerIdFromNotes({ notes })).toBe(ID);
  });

  it('returns null rather than guessing when the note does not name one', () => {
    expect(buyerIdFromNotes({ notes: 'Campaign video unlock by brand 6d1acca3-e35c-4e35-9bb7-639fa82ac4b4' })).toBeNull();
    expect(buyerIdFromNotes({ notes: 'Video subscription' })).toBeNull();
    expect(buyerIdFromNotes({ notes: null })).toBeNull();
    expect(buyerIdFromNotes({})).toBeNull();
    expect(buyerIdFromNotes(null)).toBeNull();
  });
});
