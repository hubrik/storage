// Is a hosted environment ready for real people? Looks from the outside, with the public key only,
// and changes nothing.
//
//   node scripts/preflight.mjs <supabase-url> <publishable-key> <site-url>
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [api, key, site] = process.argv.slice(2).map((a) => a.replace(/\/$/, ''));
if (!api || !key || !site) {
  console.error('Usage: node scripts/preflight.mjs <supabase-url> <publishable-key> <site-url>');
  process.exit(2);
}

let failed = 0;
async function check(name, run) {
  let problem;
  try {
    problem = await run();
  } catch (e) {
    problem = e.message;
  }
  if (problem) failed += 1;
  console.log(problem ? `✗ ${name}: ${problem}` : `✓ ${name}`);
}
const get = (url, init = {}) =>
  fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000), ...init });
async function rows(path) {
  const res = await get(`${api}/rest/v1/${path}`, { headers: { apikey: key } });
  if (!res.ok)
    throw new Error(`the database answered ${res.status}. Are all the migrations applied?`);
  return res.json();
}

for (const [kind, name] of [
  ['agreement', 'Storage agreement'],
  ['privacy', 'Privacy policy'],
  ['app_terms', 'App and plan terms'],
]) {
  await check(`${name} is final`, async () => {
    const [doc] = await rows(
      `legal_documents?kind=eq.${kind}&select=version,draft&order=version.desc&limit=1`,
    );
    if (!doc) return 'there is none';
    return doc.draft && `version ${doc.version} is still a draft`;
  });
}
await check('Email for privacy questions is set', async () => {
  const [settings] = await rows('storefront_settings?select=privacy_email');
  return !settings?.privacy_email && 'add it in Back office → Settings';
});
await check('The business that sells the plan is named', async () => {
  const [settings] = await rows(
    'storefront_settings?select=business_name,business_address,support_email,support_phone',
  );
  const missing = Object.entries(settings ?? {}).filter(([, v]) => !v);
  return missing.length > 0 && 'fill in "Who sells the plan" in Back office → Settings';
});
await check('There are no test users', async () => {
  for (const who of ['admin', 'staff', 'driver', 'maya', 'jordan']) {
    const res = await get(`${api}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${who}@storage.test`, password: 'password123' }),
    });
    if (res.ok) return `${who}@storage.test can sign in with the test password`;
    if (res.status !== 400) return `sign-in answered ${res.status}, so this could not be checked`;
  }
});
await check('Every edge function is deployed', async () => {
  const dir = fileURLToPath(new URL('../supabase/functions', import.meta.url));
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => d.name);
  const missing = [];
  for (const name of names) {
    // Any answer but 404 means it is there; most refuse a call like this one.
    const res = await get(`${api}/functions/v1/${name}`, { method: 'OPTIONS' });
    if (res.status === 404 || res.status >= 500) missing.push(`${name} (${res.status})`);
  }
  return missing.length > 0 && missing.join(', ');
});
for (const path of ['/', '/terms', '/privacy', '/delete-account']) {
  await check(`${site}${path} opens`, async () => {
    if (!site.startsWith('https://')) return 'the website must use https';
    const res = await get(`${site}${path}`);
    return !res.ok && `it answered ${res.status}`;
  });
}

console.log(
  failed ? `\n${failed} to fix.` : '\nAll good. Go through docs/production.md for the rest.',
);
process.exit(failed ? 1 : 0);
