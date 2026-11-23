// Run with: node --env-file=.env.local scripts/verify-project-task-rpcs.cjs
// Uses an invalid synthetic session. No worker/task records are changed.
const { createClient } = require('@supabase/supabase-js');
const { randomUUID } = require('node:crypto');

async function main() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Load the app Supabase environment variables first.');

  console.log(`Checking task RPCs at ${new URL(url).hostname}`);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const id = '00000000-0000-4000-8000-000000000000';
  const token = `invalid-task-verification-${randomUUID()}`;
  const calls = [
    ['mobile_list_project_tasks', { p_job_review_id: id, p_project_id: id }],
    ['mobile_preview_project_tasks', { p_project_id: id }],
    ['mobile_complete_project_task', { p_job_review_id: id, p_project_task_id: id }],
    ['mobile_uncomplete_project_task', { p_job_review_id: id, p_project_task_id: id }],
  ];

  for (const [name, args] of calls) {
    const { error } = await db.rpc(name, { ...args, p_token: token });
    if (error?.code === 'P0001' && /invalid or expired mobile session/i.test(error.message)) {
      console.log(`${name}: reachable; invalid session rejected`);
    } else {
      console.error(`${name}: FAILED (${error?.code || 'unexpected success'})`);
      process.exitCode = 1;
    }
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
