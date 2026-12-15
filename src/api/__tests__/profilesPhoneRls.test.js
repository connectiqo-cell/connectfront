/**
 * profiles.phone is column-restricted in Postgres: a broad read breaks login
 * for everyone the moment the DB-side protection is on. Own number comes from
 * the get_my_phone() RPC instead. This guards against a `*` creeping back in.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..');

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(p);
    return /\.jsx?$/.test(e.name) ? [p] : [];
  });

describe('profiles reads never pull phone', () => {
  const files = walk(SRC).map((f) => [path.relative(SRC, f), fs.readFileSync(f, 'utf8')]);

  it.each(files)('%s', (_name, code) => {
    // Direct queries: .from('profiles') ... .select(<arg>)
    const direct = /\.from\(\s*['"`]profiles['"`]\s*\)[\s\S]{0,300}?\.select\(\s*([^)]*)\)/g;
    for (const [, arg] of code.matchAll(direct)) {
      // A bare select() returns every column, phone included - the same
      // hazard as select('*'), and easy to leave behind after an update.
      expect(arg.trim()).not.toBe('');
      expect(arg).not.toMatch(/\*/);
      expect(arg).not.toMatch(/\bphone\b/);
    }
    // Embedded: profiles(...) / profiles:fk(...) / profiles!fk(...) inside another select
    const embed = /profiles(?:\s*[:!]\s*\w+)?\s*\(([^)]*)\)/g;
    for (const [, cols] of code.matchAll(embed)) {
      expect(cols).not.toMatch(/\*/);
      expect(cols).not.toMatch(/\bphone\b/);
    }
  });
});
