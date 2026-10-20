const { URL } = require('node:url');

function validateBuildEnv(env) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  for (const name of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY']) {
    if (!env[name]?.trim()) {
      throw new Error(`Missing ${name}. Set it in the EAS environment selected by the build profile before rebuilding.`);
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL must be a valid Supabase HTTPS URL.');
  }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname === 'your-project.supabase.co') {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL must be your Supabase HTTPS URL, not a placeholder.');
  }

  if (key.startsWith('sb_publishable_') && key.length > 'sb_publishable_'.length) {
    return;
  }

  let role;
  try {
    if (key.split('.').length === 3) {
      role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role;
    }
  } catch {
    // Invalid keys are rejected below without exposing their contents.
  }
  if (role !== 'anon') {
    throw new Error('EXPO_PUBLIC_SUPABASE_ANON_KEY must be a public publishable or anon key. Never embed a secret or service-role key in the app.');
  }
}

module.exports = { validateBuildEnv };

if (require.main === module) {
  try {
    validateBuildEnv(process.env);
    console.log('Supabase build configuration validated (URL and public key present).');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
