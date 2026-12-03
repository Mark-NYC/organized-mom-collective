#!/usr/bin/env node
/**
 * Refreshes src/data/wall-art-designs.json from the public shop_wall_art_public_designs() RPC (anon key: designs
 * on sale or paused only; no UIDs, files or stock). The build falls back to this snapshot when the database
 * can't be read, so commit it after switching a design's sales on. Usage: npm run wall-art:snapshot
 */
import { readFile, writeFile } from 'node:fs/promises';

const config = await readFile(new URL('../src/lib/supabase-config.ts', import.meta.url), 'utf8');
const pick = (env, constName) => process.env[env] ?? config.match(new RegExp(`const ${constName} = ['"]([^'"]+)['"]`))?.[1];
const url = pick('PUBLIC_SUPABASE_URL', 'PROJECT_URL');
const key = pick('PUBLIC_SUPABASE_ANON_KEY', 'PUBLISHABLE_KEY');
if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_ANON_KEY not found');
const res = await fetch(`${url}/rest/v1/rpc/shop_wall_art_public_designs`, {
  method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}',
});
if (!res.ok) throw new Error(`shop_wall_art_public_designs: http_${res.status} ${await res.text()}`);
const designs = await res.json();
if (!Array.isArray(designs)) throw new Error('unexpected response');
const out = new URL('../src/data/wall-art-designs.json', import.meta.url);
await writeFile(out, `${JSON.stringify(designs, null, 2)}\n`);
console.log(`wall-art-designs.json: ${designs.length} design(s): ${designs.map((d) => `${d.slug} (${d.legacy_page ? 'own page' : d.page_path})`).join(', ') || 'none'}`);
