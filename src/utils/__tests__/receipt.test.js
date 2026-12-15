jest.mock('react-native-blob-util', () => ({ fs: { dirs: { CacheDir: '/tmp' } }, writeFile: jest.fn() }));
jest.mock('react-native-share', () => ({ open: jest.fn() }));

const { buildReceiptPdf, money } = require('../receipt');

const RECEIPT = {
  number: 'CIQ-ABC123',
  date: '21 Nov 2026',
  status: 'Paid',
  billedTo: 'Nishadh (निषाध)',
  counterparty: 'Mentor Name',
  lines: [
    { label: '1:1 mentoring session', amount: 1500 },
    { label: 'Less: platform fee (incl. taxes)', amount: -225 },
  ],
  total: 1275,
  totalLabel: 'Amount received',
  reference: [{ label: 'Payment ID', value: 'pay_Abc123 (test)' }],
};

test('money formats paise-safe INR with two decimals', () => {
  expect(money(1275)).toBe('Rs. 1,275.00');
  expect(money(0)).toBe('Rs. 0.00');
  expect(money(-225)).toBe('Rs. -225.00');
});

test('pdf xref offsets point at the real object headers', () => {
  const pdf = buildReceiptPdf(RECEIPT);

  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf.endsWith('%%EOF\n')).toBe(true);
  expect(/^[\x0a\x20-\x7e]*$/.test(pdf)).toBe(true);

  const startxref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  expect(pdf.slice(startxref, startxref + 4)).toBe('xref');

  const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  expect(offsets).toHaveLength(6);
  offsets.forEach((offset, i) => {
    expect(pdf.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });

  const declared = Number(pdf.match(/<<\/Length (\d+)>>/)[1]);
  const stream = pdf.match(/stream\n([\s\S]*?)\nendstream/)[1];
  expect(stream).toHaveLength(declared);
});

test('content carries the receipt data and escapes pdf syntax', () => {
  const pdf = buildReceiptPdf(RECEIPT);

  expect(pdf).toContain('(RECEIPT)');
  expect(pdf).toContain('(No. CIQ-ABC123)');
  expect(pdf).toContain('(Rs. 1,275.00)');
  expect(pdf).toContain('(Amount received)');
  expect(pdf).toContain('(pay_Abc123 \\(test\\))');
  expect(pdf).toContain('(Nishadh \\(\\))');
});

test('a name with no latin characters still renders a placeholder', () => {
  const pdf = buildReceiptPdf({ ...RECEIPT, billedTo: 'निषाध' });
  expect(pdf).toContain('(-)');
});

const TERMS = [
  'Full ownership transfer: once this video is approved and unlocked, you irrevocably assign and transfer to Acme Brands all right, title, and interest in it, including all copyright, worldwide and in perpetuity. Acme Brands becomes its full owner and may use, edit, reproduce, publish, or otherwise exploit it in any manner, for any purpose.',
  'Your reserved right: despite that transfer, you may still keep a copy to showcase in your own personal portfolio or reel, but you may not otherwise republish, resell, or commercially exploit it once ownership has transferred.',
  'Your warranties: you confirm this is your own original work; you hold the rights to all music, footage, and other elements used in it; if any other identifiable person appears in it, you have their consent to be filmed and published; and it does not violate any law or infringe anyone else rights.',
  'Acme Brands may not use this video for any unlawful, discriminatory, or defamatory purpose, even as its owner.',
  'The campaign payout is full and final compensation for this transfer of ownership, and no further payment is owed regardless of how, or for how long, Acme Brands uses this video going forward.',
  'You indemnify the brand against any claim arising from your breach of the warranties above, for example a third-party music copyright claim.',
  'Connectiqo facilitates this agreement and the related payment between you and the brand, but is not a party to this transfer and is not liable for either side breach of it.',
  'Nothing in this agreement creates an employment, agency, or partnership relationship between you, Acme Brands, or Connectiqo.',
  'This agreement is governed by the laws of India, with disputes subject to the exclusive jurisdiction of the courts of Haridwar, Uttarakhand.',
];

test('terms spill onto extra pages and every object stays addressable', () => {
  const pdf = buildReceiptPdf({ ...RECEIPT, terms: TERMS });

  const pageCount = Number(pdf.match(/\/Count (\d+)/)[1]);
  expect(pageCount).toBeGreaterThan(1);

  // 1 catalog + 1 pages node + one page and one stream each + 2 fonts.
  const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  expect(offsets).toHaveLength(2 * pageCount + 4);
  offsets.forEach((offset, i) => {
    expect(pdf.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });

  const kids = pdf.match(/\/Kids\[([^\]]+)\]/)[1].match(/\d+ 0 R/g);
  expect(kids).toHaveLength(pageCount);

  expect(pdf).toContain('(Agreed terms)');
  expect(pdf).toContain(`(Page 1 of ${pageCount})`);
  expect(pdf).toContain(`(Page ${pageCount} of ${pageCount})`);
  // The clause numbers are drawn, so nothing was silently dropped.
  TERMS.forEach((_, i) => expect(pdf).toContain(`(${i + 1}.)`));
});

test('a long clause is wrapped, not drawn as one overlong line', () => {
  const pdf = buildReceiptPdf({ ...RECEIPT, terms: [TERMS[0]] });
  const drawn = [...pdf.matchAll(/\((.*?)\) Tj/g)].map(m => m[1]);
  const clauseLines = drawn.filter(t => TERMS[0].includes(t.slice(0, 24)) && t.length > 10);

  expect(clauseLines.length).toBeGreaterThan(1);
  // 8.5pt Helvetica across the 515pt text column at the module's own estimate.
  clauseLines.forEach(line => expect(line.length * 8.5 * 0.5).toBeLessThanOrEqual(515 - 22));
});

test('a receipt with no terms is still a single page', () => {
  expect(buildReceiptPdf(RECEIPT)).toContain('/Count 1');
});
