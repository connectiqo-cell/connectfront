import { bookingApi } from './bookingApi';
import { collabHubApi } from './collabHubApi';
import { supabase } from '../lib/supabase';

const STATUS_MESSAGES = {
  learner: {
    pending: {
      title: 'Booking submitted',
      body: (name) => `Waiting for ${name} to confirm your session.`,
      icon: 'schedule',
      accent: 'gold',
    },
    confirmed: {
      title: 'Session confirmed',
      body: (name, date) => `${name} confirmed your session${date ? ` on ${date}` : ''}.`,
      icon: 'check-circle',
      accent: 'teal',
    },
    rejected: {
      title: 'Session declined',
      body: (name) => `${name} could not accept your session.`,
      icon: 'cancel',
      accent: 'error',
    },
    completed: {
      title: 'Session completed',
      body: (name) => `Your session with ${name} is complete. Leave a review!`,
      icon: 'school',
      accent: 'purple',
    },
    cancelled: {
      title: 'Session cancelled',
      body: (name) => `Your session with ${name} was cancelled.`,
      icon: 'event-busy',
      accent: 'error',
    },
  },
  mentor: {
    pending: {
      title: 'New booking request',
      body: (name, date) => `${name} requested a session${date ? ` on ${date}` : ''}.`,
      icon: 'event',
      accent: 'gold',
    },
    confirmed: {
      title: 'Session scheduled',
      body: (name, date) => `You confirmed a session with ${name}${date ? ` on ${date}` : ''}.`,
      icon: 'event-available',
      accent: 'teal',
    },
    completed: {
      title: 'Session completed',
      body: (name) => `Your session with ${name} is marked complete.`,
      icon: 'done-all',
      accent: 'purple',
    },
    cancelled: {
      title: 'Session cancelled',
      body: (name) => `${name}'s session was cancelled.`,
      icon: 'event-busy',
      accent: 'error',
    },
    rejected: {
      title: 'Session declined',
      body: (name) => `You declined ${name}'s booking request.`,
      icon: 'block',
      accent: 'muted',
    },
  },
};

function formatSlotDate(slot) {
  if (!slot?.date) return '';
  const d = new Date(`${slot.date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return slot.date;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function otherProfile(booking, role) {
  const p = booking.profiles;
  if (Array.isArray(p)) return p[0] ?? null;
  return p ?? null;
}

function bookingToNotification(booking, role) {
  const status = booking.status;
  const cfg = STATUS_MESSAGES[role]?.[status];
  if (!cfg) return null;

  const profile = otherProfile(booking, role);
  const name =
    profile?.name || (role === 'learner' ? 'Your creator' : 'A creator');
  const dateStr = formatSlotDate(booking.availability_slots);
  const timestamp = booking.updated_at || booking.created_at;

  return {
    id: `${role}-${booking.id}-${status}`,
    type: `booking_${status}`,
    category: 'sessions',
    title: cfg.title,
    body: cfg.body(name, dateStr),
    timestamp,
    icon: cfg.icon,
    accent: cfg.accent,
    avatarUrl: profile?.avatar_url ?? null,
    bookingId: booking.id,
    role,
    status,
  };
}

/**
 * Latest message received in each chat, as notification rows. RLS already
 * limits `messages` to the user's own conversations; we only drop their own sends.
 */
async function getIncomingMessages(userId) {
  const { data, error } = await supabase
    .from('messages')
    .select('id, conversation_id, body, created_at, sender:sender_id ( name, avatar_url )')
    .neq('sender_id', userId)
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) throw error;

  const seen = new Set();
  return (data || [])
    .filter((m) => !seen.has(m.conversation_id) && seen.add(m.conversation_id))
    .map((m) => {
      const sender = Array.isArray(m.sender) ? m.sender[0] : m.sender;
      return {
        id: `message-${m.id}`,
        type: 'new_message',
        category: 'messages',
        title: sender?.name || 'New message',
        body: m.body,
        timestamp: m.created_at,
        icon: 'chat',
        accent: 'purple',
        avatarUrl: sender?.avatar_url ?? null,
        conversationId: m.conversation_id,
      };
    });
}

/**
 * CollabHub, creator side. There is no notifications table in this app (see
 * the bookings/messages derivation above), so these are derived the same way:
 * the application's own status, plus the submission's — a brand's review only
 * ever writes campaign_submissions, never the parent application, so without
 * the second half a creator sat on a stale "You're in!" row long after their
 * video had been sent back. Same copy as the web portal's feed.
 */
const APPLICATION_MESSAGES = {
  accepted: {
    title: "You're in!",
    body: (t) => `You were selected for "${t}" — start creating your video.`,
    icon: 'check-circle',
    accent: 'teal',
  },
  shortlisted: {
    title: "You've been shortlisted",
    body: (t) => `You've been shortlisted for "${t}" — the brand is reviewing finalists.`,
    icon: 'star',
    accent: 'gold',
  },
  rejected: {
    title: 'Application update',
    body: (t) => `Your application to "${t}" wasn't selected this time.`,
    icon: 'cancel',
    accent: 'muted',
  },
};

const SUBMISSION_MESSAGES = {
  approved: {
    title: 'Video approved!',
    body: (t) => `Your video for "${t}" was approved.`,
    icon: 'verified',
    accent: 'teal',
  },
  revision_requested: {
    title: 'Revision requested',
    body: (t, feedback) =>
      `The brand asked for changes to your video for "${t}"${feedback ? ` — ${feedback}` : ''}.`,
    icon: 'edit',
    accent: 'gold',
  },
  rejected: {
    title: 'Submission not approved',
    body: (t, feedback) => `Your video for "${t}" wasn't approved${feedback ? ` — ${feedback}` : ''}.`,
    icon: 'cancel',
    accent: 'error',
  },
};

async function getCollabHubNotifications(userId) {
  const [applications, submissions] = await Promise.all([
    collabHubApi.getMyApplications(userId).catch(() => []),
    collabHubApi.getReviewedSubmissionsForCreator(userId).catch(() => []),
  ]);

  const rows = [];

  (applications || []).forEach((app) => {
    const cfg = APPLICATION_MESSAGES[app.status];
    if (!cfg) return;
    const title = app.campaign?.title || 'a campaign';
    rows.push({
      id: `collabhub-${app.id}-${app.status}`,
      type: `campaign_application_${app.status}`,
      category: 'collabhub',
      title: cfg.title,
      body: cfg.body(title),
      timestamp: app.decided_at || app.applied_at,
      icon: cfg.icon,
      accent: cfg.accent,
      avatarUrl: null,
      campaignId: app.campaign_id,
      status: app.status,
    });
  });

  (submissions || []).forEach((submission) => {
    const cfg = SUBMISSION_MESSAGES[submission.status];
    if (!cfg) return;
    const title = submission.campaign_title || 'a campaign';
    rows.push({
      id: `collabhub-submission-${submission.id}-${submission.status}`,
      type: `campaign_submission_${submission.status}`,
      category: 'collabhub',
      title: cfg.title,
      body: cfg.body(title, submission.feedback),
      timestamp: submission.reviewed_at || submission.updated_at,
      icon: cfg.icon,
      accent: cfg.accent,
      avatarUrl: null,
      campaignId: submission.campaign_id,
      status: submission.status,
    });
  });

  return rows;
}

export const notificationApi = {
  getNotifications: async (userId) => {
    if (!userId) return [];

    const [learnerBookings, mentorBookings, incomingMessages, collabHub] = await Promise.all([
      bookingApi.getBookingsByLearner(userId).catch(() => []),
      bookingApi.getBookingsByMentor(userId).catch(() => []),
      getIncomingMessages(userId).catch(() => []),
      getCollabHubNotifications(userId).catch(() => []),
    ]);

    const notifications = [...incomingMessages, ...collabHub];
    (learnerBookings || []).forEach((b) => {
      const n = bookingToNotification(b, 'learner');
      if (n) notifications.push(n);
    });
    (mentorBookings || []).forEach((b) => {
      const n = bookingToNotification(b, 'mentor');
      if (n) notifications.push(n);
    });

    return notifications
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      .slice(0, 60);
  },
};
