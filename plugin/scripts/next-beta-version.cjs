// Select the next published beta without changing or reusing an existing npm version.
const fs = require('node:fs');

const stablePattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const betaPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-beta\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/;

function parseBeta(version) {
  const match = betaPattern.exec(version);
  if (!match) return null;
  const parts = match.slice(1).filter(part => part !== undefined).map(Number);
  if (parts.some(part => !Number.isSafeInteger(part))) throw new Error('Invalid beta version: ' + version);
  return parts;
}

function compare(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  }
  return Math.sign(a.length - b.length);
}

function nextBetaVersion(base, published, betaTag, runId, runAttempt) {
  if (!stablePattern.test(base)) throw new Error('Expected a stable base version');
  const target = base.split('.').map(Number);
  target[2]++;
  if (target.some(part => !Number.isSafeInteger(part))) throw new Error('Invalid stable version');
  if (!Array.isArray(published)) throw new Error('Invalid npm version list');
  if (betaTag && !parseBeta(betaTag)) throw new Error('Unexpected existing beta tag: ' + betaTag);
  const all = [...published, ...(betaTag ? [betaTag] : [])].map(parseBeta).filter(Boolean);
  const same = all.filter(parts => compare(parts.slice(0, 3), target) === 0);
  if (all.some(parts => compare(parts.slice(0, 3), target) > 0)) throw new Error('A newer beta release series already exists');
  let candidate;
  // The existing 1.0.7 series uses the older long GitHub build numbering.
  // Never publish a smaller prerelease identifier in a legacy series.
  if (same.some(parts => parts.length === 5)) {
    if (!/^[1-9]\d*$/.test(runId || '') || !/^[1-9]\d*$/.test(runAttempt || '')) {
      throw new Error('Legacy beta series requires a GitHub run ID and attempt');
    }
    candidate = target.join('.') + '-beta.' + runId + '.' + runAttempt;
  } else {
    const sequence = Math.max(0, ...same.map(parts => parts[3])) + 1;
    if (!Number.isSafeInteger(sequence)) throw new Error('Beta sequence exhausted');
    candidate = target.join('.') + '-beta.' + sequence;
  }
  const parsed = parseBeta(candidate);
  if (same.some(parts => compare(parsed, parts) <= 0)) throw new Error('Refusing to reuse or downgrade a beta version');
  if (published.includes(candidate)) throw new Error('Beta version already exists');
  return candidate;
}

if (require.main === module) {
  const [base, versionsPath, tagsPath] = process.argv.slice(2);
  const versions = JSON.parse(fs.readFileSync(versionsPath, 'utf8'));
  const { beta } = JSON.parse(fs.readFileSync(tagsPath, 'utf8'));
  console.log(nextBetaVersion(base, versions, beta, process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT));
}
module.exports = { nextBetaVersion };
