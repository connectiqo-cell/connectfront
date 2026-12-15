import moment from 'moment';

/**
 * Pure mappers behind TransactionHistoryScreen: every money row the app can
 * show, normalized into one sortable shape, and that shape mapped onto the
 * receipt PDF's fields (see utils/receipt). Kept out of the screen so the
 * amounts can be tested without mounting React Native.
 */

export const TX_TYPE = {
  SESSION_EARNED: 'session_earned',
  SESSION_PAID: 'session_paid',
  SUBSCRIPTION: 'subscription',
  OWNERSHIP: 'ownership',
  LIBRARY_SALE: 'library_sale',
};

// Statuses where money actually changed hands, so a receipt is truthful.
// 'expired' belongs here: the subscription lapsed, but it was paid for.
export const PAID_STATUSES = new Set(['completed', 'confirmed', 'active', 'expired']);

function getSessionDate(booking) {
  return booking?.availability_slots?.date || booking?.created_at;
}

export function normalizeTransactions(
  mentorTx,
  learnerTx,
  videoSubs,
  txByBooking,
  unlocks = [],
  librarySales = [],
) {
  const items = [];

  mentorTx.forEach(booking => {
    const price = booking?.mentor_profiles?.price_per_hour ?? 0;
    const status = booking?.status || 'pending';
    const dateRaw = getSessionDate(booking) || booking?.created_at;
    items.push({
      id: `earned_${booking.id}`,
      type: TX_TYPE.SESSION_EARNED,
      person: booking?.profiles,
      dateRaw,
      time: booking?.availability_slots?.start_time,
      amount: status === 'cancelled' ? 0 : price,
      status,
      tx: txByBooking?.get(booking.id) || null,
      sortDate: new Date(dateRaw || 0),
    });
  });

  learnerTx.forEach(booking => {
    const price = booking?.mentor_profiles?.price_per_hour ?? 0;
    const status = booking?.status || 'pending';
    const dateRaw = getSessionDate(booking) || booking?.created_at;
    items.push({
      id: `paid_${booking.id}`,
      type: TX_TYPE.SESSION_PAID,
      person: booking?.profiles,
      dateRaw,
      time: booking?.availability_slots?.start_time,
      amount: status === 'cancelled' ? 0 : price,
      status,
      tx: txByBooking?.get(booking.id) || null,
      sortDate: new Date(dateRaw || 0),
    });
  });

  videoSubs.forEach(sub => {
    const isExpired = sub.expires_at && new Date(sub.expires_at) < new Date();
    items.push({
      id: `sub_${sub.id}`,
      type: TX_TYPE.SUBSCRIPTION,
      person: sub.profiles,
      dateRaw: sub.unlocked_at,
      amount: sub.amount_paid ?? 0,
      status: isExpired ? 'expired' : 'active',
      expiresAt: sub.expires_at,
      sortDate: new Date(sub.unlocked_at || 0),
    });
  });

  unlocks.forEach(unlock => {
    items.push({
      id: `unlock_${unlock.id}`,
      type: TX_TYPE.OWNERSHIP,
      // A closed campaign hides its row from the creator, so the brand name
      // can be missing on an otherwise valid payment.
      person: { name: unlock.campaign?.brand?.name || 'Brand' },
      dateRaw: unlock.unlocked_at,
      // amount_paid is what the brand paid in total; the creator's cut is the
      // campaign's per-winner budget, with the platform fee on top of it.
      amount: unlock.campaign?.budget_per_winner ?? unlock.amount_paid ?? 0,
      status: 'completed',
      unlock,
      sortDate: new Date(unlock.unlocked_at || 0),
    });
  });

  librarySales.forEach(sale => {
    items.push({
      id: `sale_${sale.id}`,
      type: TX_TYPE.LIBRARY_SALE,
      // Resolved from the earnings note by earningsApi; null when the note
      // does not name one, and the receipt then says "A subscriber".
      person: sale.buyerName ? { name: sale.buyerName } : null,
      dateRaw: sale.created_at,
      amount: Number(sale.amount) || 0,
      status: sale.status || 'completed',
      sale,
      sortDate: new Date(sale.created_at || 0),
    });
  });

  return items.sort((a, b) => b.sortDate - a.sortDate);
}

function receiptNumber(item) {
  // The brand's web receipt prints this same number for the same transfer.
  if (item.unlock?.receipt_number != null) {
    return `CIQ-OWN-${String(item.unlock.receipt_number).padStart(6, '0')}`;
  }
  const raw = item.tx?.id || item.id;
  return `CIQ-${String(raw).replace(/-/g, '').slice(0, 10).toUpperCase()}`;
}

/** Brand name is per-campaign, so the stored clause keeps a placeholder. */
function fillBrand(clauses, brandName) {
  const brand = brandName || 'the brand';
  return clauses.map(clause => String(clause).split('{{brand}}').join(brand));
}

/**
 * Map a history row onto the receipt shape in utils/receipt.
 * @param agreementClauses clauses from collabHubApi.getVideoUsageAgreement(),
 *   or null - a receipt is still valid without the terms appendix.
 */
export function buildReceipt(item, selfName, agreementClauses = null) {
  const tx = item.tx || item.unlock;
  const date = moment(tx?.created_at || item.dateRaw);
  const reference = [];
  if (tx?.razorpay_payment_id) reference.push({ label: 'Payment ID', value: tx.razorpay_payment_id });
  if (tx?.razorpay_order_id) reference.push({ label: 'Order ID', value: tx.razorpay_order_id });
  if (item.unlock?.application_id) {
    reference.push({ label: 'Submission', value: item.unlock.application_id });
  }
  if (item.unlock?.agreement_accepted_at) {
    const accepted = moment(item.unlock.agreement_accepted_at);
    if (accepted.isValid()) {
      reference.push({ label: 'Terms accepted', value: accepted.format('DD MMM YYYY') });
    }
  }

  const me = selfName || 'Connectiqo user';
  const them = item.person?.name;
  const base = {
    number: receiptNumber(item),
    date: date.isValid() ? date.format('DD MMM YYYY') : '-',
    status: 'Paid',
    // Always the payer first, then the payee, named on both sides. Labelling
    // one slot "me" and the other by role made an earning read as a bill.
    billedToLabel: 'Paid by',
    counterpartyLabel: 'Paid to',
    reference,
  };

  /** Money in: they paid me. */
  const received = (fallbackName) => ({
    billedTo: them || fallbackName,
    counterparty: me,
  });

  /** Money out: I paid them. */
  const spent = (fallbackName) => ({
    billedTo: me,
    counterparty: them || fallbackName,
  });

  if (item.type === TX_TYPE.SESSION_EARNED) {
    const gross = tx ? tx.amount_total_paise / 100 : item.amount;
    const fee = tx ? tx.platform_fee_paise / 100 : 0;
    return {
      ...base,
      ...received('Learner'),
      lines: [
        { label: '1:1 mentoring session', amount: gross },
        ...(fee > 0 ? [{ label: 'Platform fee (incl. taxes)', amount: -fee }] : []),
      ],
      total: tx ? tx.mentor_earning_paise / 100 : item.amount,
      totalLabel: 'Amount received',
      note: 'Payment receipt. Platform fee is inclusive of applicable taxes.',
    };
  }

  if (item.type === TX_TYPE.OWNERSHIP) {
    const title = item.unlock?.campaign?.title;
    const brandName = item.person?.name;
    return {
      ...base,
      ...received('Brand'),
      lines: [
        { label: title ? `Ownership transfer - ${title}` : 'Content ownership transfer', amount: item.amount },
      ],
      total: item.amount,
      totalLabel: 'Amount received',
      terms: agreementClauses?.length ? fillBrand(agreementClauses, brandName) : undefined,
      note:
        'Informational record of a content ownership transfer, generated from Connectiqo records. Not a notarized certificate.',
    };
  }

  if (item.type === TX_TYPE.LIBRARY_SALE) {
    return {
      ...base,
      ...received('A subscriber'),
      lines: [{ label: 'Video library subscription', amount: item.amount }],
      total: item.amount,
      totalLabel: 'Amount received',
      note:
        'Payout receipt for a video library subscription. Amount is net of platform fees and inclusive of applicable taxes.',
    };
  }

  if (item.type === TX_TYPE.SUBSCRIPTION) {
    return {
      ...base,
      ...spent('Creator'),
      lines: [{ label: 'Video library subscription', amount: item.amount }],
      total: item.amount,
      totalLabel: 'Amount paid',
      note: 'Payment receipt. Amount is inclusive of applicable taxes.',
    };
  }

  return {
    ...base,
    ...spent('Creator'),
    lines: [{ label: '1:1 mentoring session', amount: tx ? tx.amount_total_paise / 100 : item.amount }],
    total: tx ? tx.amount_total_paise / 100 : item.amount,
    totalLabel: 'Amount paid',
    note: 'Payment receipt. Amount is inclusive of applicable taxes.',
  };
}
