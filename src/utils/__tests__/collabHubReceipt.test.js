import { buildReceipt, normalizeTransactions } from '../transactionHistory';

const unlock = {
  id: 'unl-1',
  application_id: 'app-9',
  amount_paid: 5900,
  razorpay_payment_id: 'pay_abc',
  razorpay_order_id: 'order_abc',
  unlocked_at: '2026-11-01T10:00:00.000Z',
  receipt_number: 42,
  campaign: { id: 'c1', title: 'Diwali Reels', budget_per_winner: 5000, brand: { name: 'Acme' } },
};

const rowFor = u => normalizeTransactions([], [], [], new Map(), [u])[0];

describe('CollabHub ownership payout', () => {
  it('credits the creator their per-winner budget, not what the brand paid', () => {
    const row = rowFor(unlock);
    expect(row.type).toBe('ownership');
    expect(row.amount).toBe(5000);
    expect(row.status).toBe('completed');
    expect(row.person.name).toBe('Acme');
  });

  it('falls back to the paid amount when a closed campaign hides its row', () => {
    expect(rowFor({ ...unlock, campaign: null }).amount).toBe(5900);
    expect(rowFor({ ...unlock, campaign: null }).person.name).toBe('Brand');
  });

  it('prints the same receipt number the brand sees on the web', () => {
    const receipt = buildReceipt(rowFor(unlock), 'Nisha');
    expect(receipt.number).toBe('CIQ-OWN-000042');
    expect(receipt.total).toBe(5000);
    expect(receipt.totalLabel).toBe('Amount received');
    // The brand paid; the creator was paid. Both sides named, payer first.
    expect(receipt.billedToLabel).toBe('Paid by');
    expect(receipt.billedTo).toBe('Acme');
    expect(receipt.counterpartyLabel).toBe('Paid to');
    expect(receipt.counterparty).toBe('Nisha');
    expect(receipt.lines[0].label).toContain('Diwali Reels');
    expect(receipt.reference).toEqual([
      { label: 'Payment ID', value: 'pay_abc' },
      { label: 'Order ID', value: 'order_abc' },
      { label: 'Submission', value: 'app-9' },
    ]);
  });

  it('fills the brand placeholder in the shared agreement clauses', () => {
    const receipt = buildReceipt(rowFor(unlock), 'Nisha', [
      '{{brand}} becomes its full owner, and {{brand}} may edit it.',
      'Governed by the laws of India.',
    ]);
    expect(receipt.terms).toEqual([
      'Acme becomes its full owner, and Acme may edit it.',
      'Governed by the laws of India.',
    ]);
  });

  it('issues the receipt without a terms appendix when the clauses fail to load', () => {
    expect(buildReceipt(rowFor(unlock), 'Nisha', null).terms).toBeUndefined();
    expect(buildReceipt(rowFor(unlock), 'Nisha', []).terms).toBeUndefined();
  });

  it('never leaves a bare placeholder when the brand name is missing', () => {
    const row = rowFor({ ...unlock, campaign: null });
    expect(buildReceipt(row, 'Nisha', ['{{brand}} owns it.']).terms).toEqual(['Brand owns it.']);
  });

  it('records when the creator accepted the usage terms', () => {
    const row = rowFor({ ...unlock, agreement_accepted_at: '2026-10-28T06:30:00.000Z' });
    expect(buildReceipt(row, 'Nisha').reference).toContainEqual({
      label: 'Terms accepted',
      value: '28 Oct 2026',
    });
  });

  it('omits the acceptance line when the date is missing or unusable', () => {
    const labels = r => r.reference.map(ref => ref.label);
    expect(labels(buildReceipt(rowFor(unlock), 'Nisha'))).not.toContain('Terms accepted');
    expect(
      labels(buildReceipt(rowFor({ ...unlock, agreement_accepted_at: 'not-a-date' }), 'Nisha')),
    ).not.toContain('Terms accepted');
  });

  it('never reads as though the creator paid the brand', () => {
    const receipt = buildReceipt(rowFor(unlock), 'Nisha');
    expect(receipt.billedTo).not.toBe(receipt.counterparty);
    expect(receipt.totalLabel).toBe('Amount received');
  });
});

describe('receipt direction', () => {
  const tx = {
    id: 'tx-1', booking_id: 'bk-1', status: 'paid', created_at: '2026-11-20T10:00:00Z',
    amount_total_paise: 150000, platform_fee_paise: 22500, mentor_earning_paise: 127500,
  };
  const booking = {
    id: 'bk-1', status: 'completed', created_at: '2026-11-20T10:00:00Z',
    profiles: { id: 'u2', name: 'Rahul' }, mentor_profiles: { price_per_hour: 1500 },
  };
  const byBooking = new Map([['bk-1', tx]]);
  const receiptFor = (asMentor) =>
    buildReceipt(
      normalizeTransactions(asMentor ? [booking] : [], asMentor ? [] : [booking], [], byBooking)[0],
      'Nishadh',
    );

  it('names the learner as payer when the session was an earning', () => {
    const r = receiptFor(true);
    expect([r.billedToLabel, r.billedTo]).toEqual(['Paid by', 'Rahul']);
    expect([r.counterpartyLabel, r.counterparty]).toEqual(['Paid to', 'Nishadh']);
    expect(r.totalLabel).toBe('Amount received');
  });

  it('names the signed-in user as payer when the session was a payment', () => {
    const r = receiptFor(false);
    expect([r.billedToLabel, r.billedTo]).toEqual(['Paid by', 'Nishadh']);
    expect([r.counterpartyLabel, r.counterparty]).toEqual(['Paid to', 'Rahul']);
    expect(r.totalLabel).toBe('Amount paid');
  });

  it('puts the two sides in opposite slots for the same booking', () => {
    const earned = receiptFor(true);
    const paid = receiptFor(false);
    expect(earned.billedTo).toBe(paid.counterparty);
    expect(earned.counterparty).toBe(paid.billedTo);
  });
});

describe('video library sale (the creator side)', () => {
  const sale = { id: 'earn-7', amount: '199.00', status: 'completed', created_at: '2026-09-06T06:55:48Z' };
  const row = () => normalizeTransactions([], [], [], new Map(), [], [sale])[0];

  it('reads the payout as money in, with the amount as a number', () => {
    const r = row();
    expect(r.type).toBe('library_sale');
    expect(r.amount).toBe(199);
    expect(r.status).toBe('completed');
  });

  it('names the buyer when the earnings note identified one', () => {
    const named = normalizeTransactions([], [], [], new Map(), [], [
      { ...sale, buyerName: 'Priya Sharma' },
    ])[0];
    const receipt = buildReceipt(named, 'Nishadh');
    expect([receipt.billedToLabel, receipt.billedTo]).toEqual(['Paid by', 'Priya Sharma']);
    expect(receipt.counterparty).toBe('Nishadh');
  });

  it('issues a receipt even when the buyer could not be identified', () => {
    const receipt = buildReceipt(row(), 'Nishadh');
    expect([receipt.billedToLabel, receipt.billedTo]).toEqual(['Paid by', 'A subscriber']);
    expect([receipt.counterpartyLabel, receipt.counterparty]).toEqual(['Paid to', 'Nishadh']);
    expect(receipt.totalLabel).toBe('Amount received');
    expect(receipt.total).toBe(199);
  });

  it('does not collide with a learner-side subscription for the same library', () => {
    const subscribed = { id: 's1', amount_paid: 199, unlocked_at: '2026-09-06T06:55:48Z', profiles: { name: 'Priya' } };
    const both = normalizeTransactions([], [], [subscribed], new Map(), [], [sale]);
    expect(both.map(r => r.type).sort()).toEqual(['library_sale', 'subscription']);
    expect(buildReceipt(both.find(r => r.type === 'subscription'), 'Nishadh').totalLabel).toBe('Amount paid');
    expect(buildReceipt(both.find(r => r.type === 'library_sale'), 'Nishadh').totalLabel).toBe('Amount received');
  });
});
