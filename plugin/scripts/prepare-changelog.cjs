// Stamp the package's release notes with the exact npm version being published.
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const changelogPath = path.join(root, 'CHANGELOG.md');
const schemaPath = path.join(root, 'config.schema.json');
const version = manifest.version;
let changelog = fs.readFileSync(changelogPath, 'utf8');
const versionHeading = '## ' + version;

// The second invocation (npm prepublishOnly) must produce the same result.
if (changelog.includes('## Unreleased\n')) {
  changelog = changelog.replace('## Unreleased\n', versionHeading + '\n');
}
const lines = changelog.split('\n');
const start = lines.indexOf(versionHeading);
if (start === -1) throw new Error('Missing changelog section for ' + version);
const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
const notes = lines.slice(start + 1, end === -1 ? undefined : end).join('\n').trim();
if (!notes) throw new Error('Empty changelog section for ' + version);

const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
schema.footerDisplay = '### What’s new in Temperature Tile ' + version + '\n\n' + notes;
fs.writeFileSync(changelogPath, changelog);
fs.writeFileSync(schemaPath, JSON.stringify(schema, null, 2) + '\n');
