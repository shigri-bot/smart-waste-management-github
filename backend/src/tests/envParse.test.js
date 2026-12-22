const test = require('node:test');
const assert = require('node:assert');
const { cleanValue, parseDuration, parsePositive } = require('../utils/envParse');

test('inline comments are stripped (the bug behind the login 500)', () => {
  assert.strictEqual(cleanValue('15m          # short-lived access token; the app silently renews it'), '15m');
  assert.deepStrictEqual(parseDuration('15m          # short-lived access token'), { value: '15m', ok: true });
});
test('secrets containing # are preserved unless preceded by whitespace', () => {
  assert.strictEqual(cleanValue('ab#cd'), 'ab#cd');
  assert.strictEqual(cleanValue('"has # inside"'), 'has # inside');
});
test('valid durations pass, garbage falls back', () => {
  assert.strictEqual(parseDuration('8h', '15m').value, '8h');
  assert.strictEqual(parseDuration('900', '15m').value, 900);
  assert.strictEqual(parseDuration(undefined, '15m').value, '15m');
  const bad = parseDuration('soon-ish', '15m'); assert.strictEqual(bad.ok, false); assert.strictEqual(bad.value, '15m');
});
test('positive numbers with fallback', () => {
  assert.strictEqual(parsePositive('7   # days', 3), 7);
  assert.strictEqual(parsePositive('abc', 3), 3);
  assert.strictEqual(parsePositive('-1', 3), 3);
});
test('env.js loads with a commented value and yields a usable duration', () => {
  const M = require('module'); const orig = M._load;
  M._load = function (r, ...a) { return r === 'dotenv' ? { config() {} } : orig.call(this, r, ...a); };
  Object.assign(process.env, { MONGODB_URI: 'mongodb://x/y', JWT_SECRET: 's'.repeat(40), JWT_EXPIRES_IN: '15m          # short-lived', REFRESH_TOKEN_DAYS: '7  # days' });
  delete require.cache[require.resolve('../config/env')];
  const cfg = require('../config/env');
  M._load = orig;
  assert.strictEqual(cfg.jwtExpiresIn, '15m'); assert.strictEqual(cfg.refreshDays, 7);
});
