/**
 * mentor_profiles is column-restricted in Postgres: bank_account, ifsc,
 * upi_id, account_holder_name and the razorpay/kyc columns have no SELECT
 * grant for anon/authenticated (20261213000000_protect_mentor_payout_columns),
 * and without a table-wide grant a `*` or bare `.select()` fails the whole
 * query with "permission denied". This guards against one creeping back in.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..');
const PRIVATE_COLUMNS = /\b(bank_account|ifsc|upi_id|account_holder_name|kyc_status|razorpay_(account|contact|fund_account)_id|razorpay_account_status)\b/;

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(p);
    return /\.jsx?$/.test(e.name) ? [p] : [];
  });

describe('mentor_profiles reads never pull payout columns', () => {
  const files = walk(SRC).map((f) => [path.relative(SRC, f), fs.readFileSync(f, 'utf8')]);

  it.each(files)('%s', (_name, code) => {
    const direct = /\.from\(\s*['"`]mentor_profiles['"`]\s*\)[\s\S]{0,700}?\.select\(\s*([^)]*)\)/g;
    for (const [, arg] of code.matchAll(direct)) {
      expect(arg.trim()).not.toBe('');
      expect(arg).not.toMatch(/\*/);
      expect(arg).not.toMatch(PRIVATE_COLUMNS);
    }
    const embed = /mentor_profiles(?:\s*[:!]\s*\w+)?\s*\(([^)]*)\)/g;
    for (const [, cols] of code.matchAll(embed)) {
      expect(cols).not.toMatch(/\*/);
      expect(cols).not.toMatch(PRIVATE_COLUMNS);
    }
  });
});
