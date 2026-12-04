#!/usr/bin/env node
/**
 * Refreshes src/data/studio-designs.json from the public studio_public_designs() RPC (anon key: designs on sale
 * only, live approved version, current prices; no costs, files or Gelato ids). Usage: npm run studio:snapshot
 */
import { readFile, writeFile } from 'node:fs/promises';

const config = await readFile(new URL('../src/lib/supabase-config.ts', import.meta.url), 'utf8');
const pick = (env, constName) => process.env[env] ?? config.match(new RegExp(`const ${constName} = ['"]([^'"]+)['"]`))?.[1];
const url = pick('PUBLIC_SUPABASE_URL', 'PROJECT_URL');
const key = pick('PUBLIC_SUPABASE_ANON_KEY', 'PUBLISHABLE_KEY');
if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_ANON_KEY not found');
const res = await fetch(`${url}/rest/v1/rpc/studio_public_designs`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
if (res.status === 404) { console.log('studio_public_designs not deployed yet: snapshot unchanged'); process.exit(0); }
if (!res.ok) throw new Error(`studio_public_designs: http_${res.status} ${await res.text()}`);
const designs = await res.json();
if (!Array.isArray(designs) || designs.some((d) => !/^[a-z0-9-]+$/.test(d.slug))) throw new Error('unexpected response');
await writeFile(new URL('../src/data/studio-designs.json', import.meta.url), `${JSON.stringify(designs, null, 2)}\n`);
console.log(`studio-designs.json: ${designs.length} design(s): ${designs.map((d) => `${d.slug}@${d.design_version}`).join(', ') || 'none'}`);
