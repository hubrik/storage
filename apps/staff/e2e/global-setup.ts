// Builds a fake camera feed that shows a bin label and a shelf label, one second each,
// so the browser's camera "sees" real Storage.ai labels.
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';

export const CACHE = join(__dirname, '.cache');
export const VIDEO = join(CACHE, 'labels.y4m');

export default async function globalSetup() {
  mkdirSync(CACHE, { recursive: true });
  const status = JSON.parse(
    execSync('pnpm exec supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as { API_URL: string; SECRET_KEY: string };
  const admin = createClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });

  const codeFor = async (name: string) => {
    const { data: loc } = await admin.from('locations').select('id').eq('name', name).single();
    const { data: label } = await admin
      .from('labels')
      .select('code')
      .eq('target_id', loc!.id)
      .is('retired_at', null)
      .single();
    return label!.code as string;
  };
  const bin = await codeFor('B-02');
  const shelf = await codeFor('C1');
  writeFileSync(join(CACHE, 'codes.json'), JSON.stringify({ bin, shelf }));

  for (const [name, code] of [
    ['bin', bin],
    ['shelf', shelf],
  ] as const) {
    await QRCode.toFile(join(CACHE, `${name}.png`), `http://localhost:3000/l/${code}`, {
      width: 300,
      margin: 4,
    });
  }
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-loop',
    '1',
    '-t',
    '1',
    '-i',
    join(CACHE, 'bin.png'),
    '-loop',
    '1',
    '-t',
    '1',
    '-i',
    join(CACHE, 'shelf.png'),
    '-filter_complex',
    '[0:v]pad=480:360:90:30:white[a];[1:v]pad=480:360:90:30:white[b];[a][b]concat=n=2:v=1,fps=5,format=yuv420p,loop=10:10:0',
    '-t',
    '22',
    VIDEO,
  ]);
}
