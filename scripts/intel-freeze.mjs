#!/usr/bin/env node
/**
 * The evaluation freeze (docs/intelligence/EVALUATION_PLAN.md → Freeze): SHA-256 hashes of everything that decides what
 * the model is asked and how answers are scored:
 *   prompts      each task's prompt version, instructions, schema, reasoning effort, limits and validators
 *   households   every evaluation household and every held-out household (their full state and history)
 *   context      the code that builds what the model sees (facts, context packs)
 *   scoring      rubrics, contrasts, the longitudinal set, held-out rubrics, the grading code, the gates and ceilings
 *
 *   node scripts/intel-freeze.mjs           check against docs/intelligence/EVAL_FREEZE.json (exit 1 if anything moved)
 *   node scripts/intel-freeze.mjs --write   write the manifest (a deliberate act: the diff shows what changed)
 *
 * scripts/intel-eval.mjs refuses --live when the check fails.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url);
const MANIFEST = 'docs/intelligence/EVAL_FREEZE.json';
const sha = (x) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
const file = (p) => sha(readFileSync(p, 'utf8'));

export async function freezeHashes() {
  const { TASKS } = await jiti.import('../supabase/functions/_shared/intel/tasks.ts');
  const { WORLDS, RUBRICS, CONTRASTS, LONGITUDINAL } = await jiti.import('../src/lib/intel/eval/worlds.ts');
  const { HELDOUT, HELDOUT_RUBRICS } = await jiti.import('../src/lib/intel/eval/heldout.ts');
  const prompts = Object.fromEntries(Object.entries(TASKS).map(([k, t]) => [k, sha({ v: t.promptVersion, system: t.system, schema: t.schema.toString(), reasoning: t.reasoning, maxInputChars: t.maxInputChars,
    maxOutputTokens: t.maxOutputTokens.toString(), cache: t.cache.toString(), validInput: t.validInput.toString(), validOutput: t.validOutput.toString() })]));
  const households = Object.fromEntries([...Object.entries(WORLDS), ...Object.entries(HELDOUT)].map(([k, mk]) => [k, sha(mk())]));
  const runner = readFileSync('scripts/intel-eval.mjs', 'utf8');
  const gates = (runner.match(/^const (CEILING|GATE) = .*$/gm) ?? []).join('\n');
  return {
    prompts, households,
    context: { 'tasks.ts (shared rules)': file('supabase/functions/_shared/intel/tasks.ts'), 'provider.ts (prices, bounds)': file('supabase/functions/_shared/intel/provider.ts'),
      'world.ts': file('src/lib/intel/world.ts'), 'context.ts': file('src/lib/intel/context.ts'), 'engine.ts': file('src/lib/intel/engine.ts') },
    scoring: { rubrics: sha(RUBRICS), contrasts: sha(CONTRASTS), longitudinal: sha(LONGITUDINAL), heldoutRubrics: sha(HELDOUT_RUBRICS), 'grade.ts': file('src/lib/intel/eval/grade.ts'), 'timeline.ts (rubric v2)': file('src/lib/intel/eval/timeline.ts'), 'scoring.ts (scoring v3)': file('src/lib/intel/eval/scoring.ts'), 'consolidate.ts': file('src/lib/intel/consolidate.ts'), 'unseen.ts (generator)': file('src/lib/intel/eval/unseen.ts'), 'unseen seed (sealed)': existsSync('evals/intel/unseen/SEED') ? file('evals/intel/unseen/SEED') : 'none', gates: sha(gates) },
  };
}

export async function checkFreeze() {
  let frozen;
  try { frozen = JSON.parse(readFileSync(MANIFEST, 'utf8')); } catch { return { ok: false, moved: ['no manifest'] }; }
  const now = await freezeHashes();
  const moved = [];
  for (const group of ['prompts', 'households', 'context', 'scoring']) for (const [k, v] of Object.entries({ ...frozen.hashes[group], ...now[group] })) if (frozen.hashes[group]?.[k] !== now[group]?.[k]) moved.push(`${group}: ${k}`);
  return { ok: !moved.length, moved, frozenOn: frozen.frozenOn };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--write')) {
    const hashes = await freezeHashes();
    writeFileSync(MANIFEST, `${JSON.stringify({ frozenOn: new Date().toISOString().slice(0, 10), note: 'Frozen before any live call. Changing a prompt, household, rubric, gate or the grading code requires regenerating this file deliberately (node scripts/intel-freeze.mjs --write); the diff shows what moved.', hashes }, null, 2)}\n`);
    console.log(`wrote ${MANIFEST}`);
  } else {
    const r = await checkFreeze();
    console.log(r.ok ? `frozen ${r.frozenOn}: unchanged` : `MOVED since the freeze:\n  ${r.moved.join('\n  ')}`);
    process.exit(r.ok ? 0 : 1);
  }
}
