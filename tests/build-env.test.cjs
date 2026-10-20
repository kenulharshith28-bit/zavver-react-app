const assert = require('node:assert/strict');
const test = require('node:test');
const { validateBuildEnv } = require('../scripts/validate-build-env.cjs');

const valid = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://test-project.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_test-key',
};
const jwt = (role) => `header.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;

test('accepts public publishable and legacy anon keys', () => {
  assert.doesNotThrow(() => validateBuildEnv(valid));
  assert.doesNotThrow(() => validateBuildEnv({ ...valid, EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') }));
});

test('rejects each missing or blank variable before bundling', () => {
  for (const name of Object.keys(valid)) {
    for (const value of [undefined, '', '   ']) {
      assert.throws(() => validateBuildEnv({ ...valid, [name]: value }), new RegExp(`Missing ${name}`));
    }
  }
});

test('rejects invalid or placeholder URLs', () => {
  for (const url of ['not-a-url', 'http://test-project.supabase.co', 'https://your-project.supabase.co']) {
    assert.throws(() => validateBuildEnv({ ...valid, EXPO_PUBLIC_SUPABASE_URL: url }), /HTTPS URL/);
  }
});

test('rejects service-role, secret, malformed, and placeholder keys without printing them', () => {
  for (const key of [jwt('service_role'), 'sb_secret_private', 'header.invalid.signature', 'your-public-anon-key', 'sb_publishable_']) {
    assert.throws(() => validateBuildEnv({ ...valid, EXPO_PUBLIC_SUPABASE_ANON_KEY: key }), (error) => {
      assert.match(error.message, /public publishable or anon key/);
      assert.equal(error.message.includes(key), false);
      return true;
    });
  }
});
