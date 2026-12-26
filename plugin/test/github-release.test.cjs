const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function withRelease(version, mode, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temptile-release-'));
  try {
    fs.mkdirSync(path.join(dir, 'bin'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }));
    fs.writeFileSync(path.join(dir, 'config.schema.json'), JSON.stringify({
      footerDisplay: '### What’s new in Temperature Tile ' + (options.notesVersion || version) + '\n\n- Release notes.',
    }));
    // Mock every external Git/GitHub operation: no network or real release changes.
    fs.writeFileSync(path.join(dir, 'bin', 'gh'), '#!/bin/bash\nif [[ "$2" == view ]]; then\n  if [[ -n "$EXISTING" ]]; then echo "$EXISTING"; exit 0; fi\n  exit 1\nfi\nprintf "%s\\n" "$@" > "$RUNNER_TEMP/gh-args"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'bin', 'git'), '#!/bin/bash\nif [[ -n "$EXISTING_TARGET" ]]; then printf "%s\\trefs/tags/vtest\\n" "$EXISTING_TARGET"; fi\n', { mode: 0o755 });
    const result = spawnSync('bash', [path.join(__dirname, '../scripts/github-release.sh'), mode], {
      cwd: dir, encoding: 'utf8',
      env: { ...process.env, PATH: path.join(dir, 'bin') + path.delimiter + process.env.PATH,
        GITHUB_REPOSITORY: 'example/test', GITHUB_SHA: 'test-commit', RUNNER_TEMP: dir,
        EXISTING: options.existing || '', EXISTING_TARGET: options.target || '' },
    });
    const read = name => fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : '';
    return { status: result.status, args: read('gh-args').split('\n').filter(Boolean), notes: read('temperature-tile-release-notes.md') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('stable GitHub release uses matching notes and latest only', () => {
  const r = withRelease('1.0.8', 'stable');
  assert.equal(r.status, 0);
  assert.ok(r.args.includes('v1.0.8'));
  assert.ok(r.args.includes('--latest'));
  assert.ok(!r.args.includes('--prerelease'));
  assert.match(r.notes, /1\.0\.8/);
});
test('beta GitHub release cannot replace stable latest', () => {
  const r = withRelease('1.0.8-beta.4', 'beta');
  assert.equal(r.status, 0);
  assert.ok(r.args.includes('v1.0.8-beta.4'));
  assert.ok(r.args.includes('--prerelease'));
  assert.ok(r.args.includes('--latest=false'));
});
test('release refuses incorrect channel, mismatched notes and conflicting tags', () => {
  for (const r of [
    withRelease('1.0.8-beta.4', 'stable'),
    withRelease('1.0.8', 'beta'),
    withRelease('1.0.8', 'stable', { notesVersion: '1.0.7' }),
    withRelease('1.0.8', 'stable', { target: 'another-commit' }),
  ]) {
    assert.notEqual(r.status, 0);
    assert.deepEqual(r.args, []);
  }
});
test('existing release is not changed, and a channel mismatch is rejected', () => {
  const same = withRelease('1.0.8', 'stable', { existing: 'false' });
  assert.equal(same.status, 0);
  assert.deepEqual(same.args, []);
  const wrong = withRelease('1.0.8', 'stable', { existing: 'true' });
  assert.notEqual(wrong.status, 0);
  assert.deepEqual(wrong.args, []);
});
