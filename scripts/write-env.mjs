// Writes local .env files for each app from the running local Supabase stack.
// Only ever local values: staging and production keys live in Vercel, EAS and Supabase secrets.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const status = JSON.parse(
  execSync('supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
);
const url = status.API_URL;
const key = status.PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Local Supabase is not running. Run `pnpm db:start` first.');

const files = {
  'apps/web/.env.local': `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${key}\n`,
  'apps/customer/.env.local': `EXPO_PUBLIC_SUPABASE_URL=${url}\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${key}\n`,
  'apps/staff/.env.local': `EXPO_PUBLIC_SUPABASE_URL=${url}\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${key}\n`,
};
for (const [path, body] of Object.entries(files)) {
  writeFileSync(path, body);
  console.log(`wrote ${path}`);
}
