const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextBetaVersion } = require('../scripts/next-beta-version.cjs');

test('a new patch series starts with beta.1 despite old long beta versions', () => {
  assert.equal(nextBetaVersion('1.0.7', ['1.0.7', '1.0.7-beta.50684204914.1'], '1.0.7-beta.50684204914.1'), '1.0.8-beta.1');
});
test('short beta numbering increases from all published versions, not just the tag', () => {
  assert.equal(nextBetaVersion('1.0.7', ['1.0.8-beta.1', '1.0.8-beta.3'], '1.0.8-beta.1'), '1.0.8-beta.4');
  assert.equal(nextBetaVersion('1.0.7', ['1.0.8-beta.9'], '1.0.8-beta.9'), '1.0.8-beta.10');
});
test('a legacy series keeps its numbering until it becomes stable', () => {
  assert.equal(nextBetaVersion('1.0.6', ['1.0.7-beta.50684204914.1'], '1.0.7-beta.50684204914.1', '50684204915', '1'), '1.0.7-beta.50684204915.1');
  assert.throws(() => nextBetaVersion('1.0.6', ['1.0.7-beta.50684204914.1'], '1.0.7-beta.50684204914.1', '50684204914', '1'), /reuse or downgrade/);
});
test('refuses a future release series, invalid base or unsupported beta tag', () => {
  assert.throws(() => nextBetaVersion('1.0.6', ['1.0.8-beta.1'], '1.0.8-beta.1'), /newer beta/);
  assert.throws(() => nextBetaVersion('1.0.7-beta.1', [], undefined), /stable base/);
  assert.throws(() => nextBetaVersion('1.0.7', [], 'latest'), /Unexpected existing beta tag/);
});
test('a newer tag is included even when the registry version list lags', () => {
  assert.equal(nextBetaVersion('1.0.7', ['1.0.8-beta.1'], '1.0.8-beta.2'), '1.0.8-beta.3');
});
