#!/usr/bin/env node
/**
 * Which Supabase Edge Functions a change affects (used by .github/workflows/deploy-edge-functions.yml).
 *
 *   node scripts/functions-to-deploy.mjs --changed <file> [<file> ...]   functions whose own folder, or any
 *                                                                         file they import (transitively), changed
 *   node scripts/functions-to-deploy.mjs --names <a> [<b> ...]          check an explicit list
 *
 * Prints one function name per line. Exits 1 (and names them) if a function would be deployed without its own
 * [functions.<name>] block in supabase/config.toml: the CLI would deploy it with verify_jwt = true and break it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';

const ROOT = 'supabase/functions';
const all = readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(join(ROOT, d.name, 'index.ts'))).map((d) => d.name);
const config = readFileSync('supabase/config.toml', 'utf8');
const configured = new Set([...config.matchAll(/^\[functions\.([a-z0-9-]+)\]/gm)].map((m) => m[1]));

/** Every local file a function's entry point reaches through relative imports. */
function closure(fn) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
      visit(normalize(join(dirname(file), m[1] ?? m[2])));
    }
  };
  visit(join(ROOT, fn, 'index.ts'));
  return seen;
}

const [mode, ...args] = process.argv.slice(2);
let picked;
if (mode === '--names') {
  const unknown = args.filter((a) => !all.includes(a));
  if (unknown.length) { console.error(`Unknown function(s): ${unknown.join(', ')}`); process.exit(1); }
  picked = args;
} else if (mode === '--changed') {
  const changed = new Set(args.map((f) => normalize(f)));
  const everything = changed.has(normalize('supabase/config.toml'));
  picked = all.filter((fn) => everything
    ? false // config changes alone redeploy nothing; dispatch the workflow with names to apply a setting
    : [...closure(fn)].some((f) => changed.has(f)) || [...changed].some((f) => !relative(join(ROOT, fn), f).startsWith('..')));
} else {
  console.error('usage: --changed <files…> | --names <functions…>');
  process.exit(2);
}

const unconfigured = picked.filter((fn) => !configured.has(fn));
if (unconfigured.length) {
  console.error(`No [functions.<name>] block in supabase/config.toml for: ${unconfigured.join(', ')}. Add one (verify_jwt as it is live) first.`);
  process.exit(1);
}
process.stdout.write(picked.sort().join('\n') + (picked.length ? '\n' : ''));
