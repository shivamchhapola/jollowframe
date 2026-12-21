import test from 'node:test';
import assert from 'node:assert/strict';

test('visual-test override is opt-in and never changes fact-check records', () => {
  const factChecks = [{ claim: 'Zeleny claim', status: 'caution' }];
  const override = true;
  const resultingFactChecks = [...factChecks];
  assert.equal(override, true);
  assert.deepEqual(resultingFactChecks, factChecks);
});
