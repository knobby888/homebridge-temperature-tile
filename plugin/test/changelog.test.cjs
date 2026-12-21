const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('release notes match the package version and remain identical after a repeat build', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temptile-changelog-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '1.0.3-beta.100.1' }));
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n\n- A new feature.\n\n## 1.0.2\n\n- Earlier fix.\n');
    fs.writeFileSync(path.join(dir, 'config.schema.json'), JSON.stringify({ headerDisplay: 'Existing settings', schema: { type: 'object' } }));
    const run = () => execFileSync(process.execPath, [path.join(__dirname, '../scripts/prepare-changelog.cjs'), dir]);
    run();
    const changelog = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
    const schema = fs.readFileSync(path.join(dir, 'config.schema.json'), 'utf8');
    assert.match(changelog, /## 1\.0\.3-beta\.100\.1/);
    assert.match(changelog, /Earlier fix/);
    const parsed = JSON.parse(schema);
    assert.match(parsed.footerDisplay, /1\.0\.3-beta\.100\.1/);
    assert.match(parsed.footerDisplay, /A new feature/);
    assert.doesNotMatch(parsed.footerDisplay, /Earlier fix/);
    assert.equal(parsed.headerDisplay, 'Existing settings');
    run();
    assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), changelog);
    assert.equal(fs.readFileSync(path.join(dir, 'config.schema.json'), 'utf8'), schema);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
