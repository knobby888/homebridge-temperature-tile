#!/usr/bin/env node
'use strict';

// This check runs against tracked source, not the Homebridge machine.
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const root = resolve(__dirname, '../..');
const paths = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const allowed = /^(?:\.gitignore|README\.md|LICENSE|SECURITY\.md|\.github\/workflows\/[\w-]+\.ya?ml|plugin\/(?:README\.md|CHANGELOG\.md|LICENSE|package\.json|package-lock\.json|config\.schema\.json|tsconfig\.json|[\w-]+\.sh|src\/[\w-]+\.ts|scripts\/[\w-]+\.(?:cjs|sh)|test\/[\w-]+(?:\.test)?\.cjs|homebridge-ui\/server\.js|homebridge-ui\/public\/[\w-]+\.(?:js|html|css)))$/;
const secretPatterns = [
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|npm_[A-Za-z0-9]{30,})\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/,
  /["'](?:accessToken|apiToken|apiKey|clientSecret|secret|password)["']\s*:\s*["'][A-Za-z0-9+/=_-]{24,}["']/i,
];
const failures = [];
for (const path of paths) {
  if (!allowed.test(path)) {
    failures.push(path + ': unexpected tracked path');
    continue;
  }
  const content = readFileSync(resolve(root, path), 'utf8');
  if (secretPatterns.some(pattern => pattern.test(content))) {
    failures.push(path + ': potential credential (value withheld)');
  }
}
if (failures.length) {
  console.error('Source safety check failed:\n' + failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Source safety check passed (' + paths.length + ' tracked files).');
}
