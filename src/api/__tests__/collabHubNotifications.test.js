/**
 * A brand's review only ever writes campaign_submissions, never the parent
 * application — so the feed has to derive from both, or a creator sits on a
 * stale "You're in!" long after their video came back. Mirrors the web
 * portal's collabHubNotifications.
 */
jest.mock('../../lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('../bookingApi', () => ({
  bookingApi: { getBookingsByLearner: async () => [], getBookingsByMentor: async () => [] },
}));

const mockGetMyApplications = jest.fn();
const mockGetReviewed = jest.fn();
jest.mock('../collabHubApi', () => ({
  collabHubApi: {
    getMyApplications: (...a) => mockGetMyApplications(...a),
    getReviewedSubmissionsForCreator: (...a) => mockGetReviewed(...a),
  },
}));

import { notificationApi } from '../notificationApi';
import { supabase } from '../../lib/supabase';

describe('CollabHub notifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // getIncomingMessages: no messages.
    supabase.from.mockReturnValue({
      select: () => ({ neq: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
    });
    mockGetMyApplications.mockResolvedValue([
      {
        id: 'app-1',
        campaign_id: 'camp-1',
        status: 'accepted',
        applied_at: '2026-12-01T00:00:00Z',
        decided_at: '2026-12-02T00:00:00Z',
        campaign: { title: 'Winter Push' },
      },
      { id: 'app-2', campaign_id: 'camp-2', status: 'pending', applied_at: '2026-12-01T00:00:00Z' },
    ]);
    mockGetReviewed.mockResolvedValue([
      {
        id: 'sub-1',
        application_id: 'app-1',
        status: 'revision_requested',
        feedback: 'Trim the intro',
        reviewed_at: '2026-12-03T00:00:00Z',
        campaign_id: 'camp-1',
        campaign_title: 'Winter Push',
      },
    ]);
  });

  it('surfaces the brand review, not just the application decision', async () => {
    const rows = await notificationApi.getNotifications('creator-1');
    const review = rows.find((r) => r.type === 'campaign_submission_revision_requested');

    expect(review).toBeTruthy();
    expect(review.category).toBe('collabhub');
    expect(review.body).toContain('Trim the intro');
    // The tap target the notifications screen navigates with.
    expect(review.campaignId).toBe('camp-1');
    // Newest first: the review happened after the acceptance.
    expect(rows[0].id).toBe(review.id);
  });

  it('keeps the application decision and ignores undecided applications', async () => {
    const rows = await notificationApi.getNotifications('creator-1');

    expect(rows.find((r) => r.type === 'campaign_application_accepted')).toBeTruthy();
    expect(rows.some((r) => r.id.includes('app-2'))).toBe(false);
  });

  it('survives a CollabHub read failing', async () => {
    mockGetReviewed.mockRejectedValue(new Error('rls'));
    const rows = await notificationApi.getNotifications('creator-1');

    expect(rows.some((r) => r.type === 'campaign_application_accepted')).toBe(true);
  });
});
