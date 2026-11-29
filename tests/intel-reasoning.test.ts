/**
 * The contextual intelligence layer (docs/intelligence/INTELLIGENCE_ARCHITECTURE.md): context packs (minimal but
 * sufficient), the eight tasks' validators (grounding and semantic checks), cache isolation and invalidation, the
 * evaluation households and rubrics, pattern re-testing, explanations, the opt-in V21 hooks and the Lab's no-calls rule.
 * No model is called anywhere here: the scripted stand-in (not AI) exercises the pipeline.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TokenSpace, collabPack, crossPack, interpretPack, meetingPack, patternPack, prepPack, prioritizePack, upcomingEvents } from '../src/lib/intel/context';
import { runEngine } from '../src/lib/intel/engine';
import { DISCOVERY, contrast, grade, recsFromRules, testHypotheses, testHypothesis, type Hypothesis } from '../src/lib/intel/eval/grade';
import { standIn } from '../src/lib/intel/eval/standin';
import { CONTRASTS, EVAL_MONDAY, LONGITUDINAL, RUBRICS, WORLDS } from '../src/lib/intel/eval/worlds';
import { engineView, withEngine } from '../src/lib/intel/view';
import { buildTodayV21, carryForward } from '../src/lib/v21/today';
import { markSeen } from '../src/lib/v21/model';
import { addDays } from '../src/lib/calendar/recurrence';
import { TASKS, fingerprint, idsIn, phraseOk, trimAgenda } from '../supabase/functions/_shared/intel/tasks';

const worlds = Object.fromEntries(Object.keys(WORLDS).map((id) => [id, WORLDS[id]()]));
const B = () => WORLDS['twin-b']();
const packsOf = (id: string) => {
  const w = WORLDS[id](); const ts = new TokenSpace(w);
  return [
    ...upcomingEvents(w, 7).filter((e) => !e.recurring).map((e) => ['interpret-event', interpretPack(ts, e.link, e.date)] as const),
    ...(w.state.extraEvents.some((e) => e.id === 'e-olympiad') ? [['proactive-prep', prepPack(ts, 'e-olympiad', addDays(EVAL_MONDAY, 12))] as const] : []),
    ['cross-event', crossPack(ts)] as const, ['collaboration', collabPack(ts)] as const,
    ...(w.observations.length ? [['pattern-discovery', patternPack(ts)] as const] : []),
  ];
};

describe('context packs: minimal, relevant, sufficient', () => {
  it('every pack for every household passes its task\'s own input checks and stays small', () => {
    for (const id of Object.keys(WORLDS)) for (const [task, p] of packsOf(id)) {
      expect(TASKS[task].validInput(p.input), `${id} ${task}`).toBeNull();
      expect(JSON.stringify(p.input).length, `${id} ${task}`).toBeLessThan(TASKS[task].maxInputChars);
    }
  });
  it('carry no names, ages, private calendar titles, notes or dates', () => {
    for (const id of Object.keys(WORLDS)) {
      const w = worlds[id];
      const names = w.household.members.map((m) => m.firstName);
      for (const [task, p] of packsOf(id)) {
        const text = JSON.stringify(p.input);
        for (const n of names) expect(text, `${id} ${task} ${n}`).not.toMatch(new RegExp(`\\b${n}\\b`));
        expect(text, `${id} ${task}`).not.toMatch(/Volunteer|Saturday shift|"Work"|birthYear|birthMonth|20\d\d-\d\d-\d\d|Grandma/);
      }
    }
  });
  it('keep what reasoning needs: for Gomez\'s tournament, who usually drives, that gear was missed, who can own it, who is busy', () => {
    const w = B(); const ts = new TokenSpace(w);
    const p = interpretPack(ts, 'e-tournament', addDays(EVAL_MONDAY, 5));
    const facts = (p.input as { facts: { fact: string; need: string }[] }).facts;
    expect(facts.some((f) => f.fact === 'usually-owner' && f.need === 'ride')).toBe(true);
    expect(facts.some((f) => f.fact === 'forgot-before' && f.need === 'gear')).toBe(true);
    expect(facts.some((f) => f.fact === 'child-can-own' && f.need === 'gear')).toBe(true);
    const ev = (p.input as { event: { adults_needed: boolean; buffer_minutes: number; drop_off: { from_time: string; free: string[]; busy: string[] }; pick_up: { free: string[] } } }).event;
    expect(ev.adults_needed).toBe(true);
    // Who is busy is computed by code for THIS event, with travel time (away: 45 minutes before 7:30).
    expect(ev.buffer_minutes).toBe(45);
    expect(ev.drop_off).toMatchObject({ from_time: '06:45', free: [], busy: [ts.member('b-maria'), ts.member('b-luis')] });
    expect(ev.pick_up.free).toEqual([ts.member('b-maria'), ts.member('b-luis')]);
  });
  it('availability is per event and date, never a weekday-level guess (no "unavailable on weekdays" in any pack)', () => {
    const w = B(); const ts = new TokenSpace(w);
    for (const p of [interpretPack(ts, 'e-tournament', addDays(EVAL_MONDAY, 5)), crossPack(ts), collabPack(ts), prepPack(ts, 'e-olympiad', addDays(EVAL_MONDAY, 12))])
      expect(JSON.stringify(p.input)).not.toMatch(/adult-unavailable|weekday:/);
    // Practice at 5:30 after work that ends at 5: everyone is free (the Phase B false question).
    const practice = (crossPack(ts).input as { events: { title: string; drop_off?: { free: string[] } }[] }).events.find((e) => /practice/i.test(e.title))!;
    expect(practice.drop_off!.free).toEqual([ts.member('b-maria'), ts.member('b-luis')]);
    // Maria's one volunteer shift blocks only that Saturday; with Luis free (the changed world), he is free for it.
    const ch = new TokenSpace(WORLDS['twin-b-changed']());
    expect((interpretPack(ch, 'e-tournament', addDays(EVAL_MONDAY, 5)).input as { event: { drop_off: { free: string[] } } }).event.drop_off.free).toEqual([ch.member('b-luis')]);
  });
  it('a first-time event gets analogies from the family\'s own history (away games, a field trip), one per series, with who did what', () => {
    const w = B(); const ts = new TokenSpace(w);
    const a = (prepPack(ts, 'e-olympiad', addDays(EVAL_MONDAY, 12)).input as { analogies: { title: string; times: number; needs_done: { need: string; missed: number }[] }[] }).analogies;
    expect(a.map((x) => x.title).sort()).toEqual(['Field trip to the science museum', 'Soccer game (away)']);
    expect(a.find((x) => x.title.startsWith('Soccer'))!.times).toBe(5);
    expect(a.find((x) => x.title.startsWith('Soccer'))!.needs_done.find((n) => n.need === 'gear')!.missed).toBe(2);
  });
  it('tokens are stable across a household\'s packs, and map back to names only on our side', () => {
    const w = B(); const ts = new TokenSpace(w);
    const m1 = ts.member('b-maria');
    expect(m1).toBe('M1');
    expect(ts.label(`${m1} drives`)).toBe('Maria drives');
    expect(ts.title('Grandma’s birthday')).toMatch(/^P[0-9]+’s birthday$/);
  });
});

describe('the eight tasks: grounding and semantic checks', () => {
  const w = B(); const ts = new TokenSpace(w);
  const ie = interpretPack(ts, 'e-tournament', addDays(EVAL_MONDAY, 5));
  const xe = crossPack(ts);
  it('the stand-in\'s answers pass every validator for every household (pipeline integrity)', () => {
    for (const id of Object.keys(WORLDS)) for (const [task, p] of packsOf(id)) expect(TASKS[task].validOutput(standIn(task, p.input), p.input), `${id} ${task}`).toBeNull();
  });
  it('rejects invented ids, uncited claims and blame or assignment language', () => {
    const ok = standIn('interpret-event', ie.input);
    expect(TASKS['interpret-event'].validOutput({ ...ok, evidence: ['F99'] }, ie.input)).toBe('evidence');
    expect(TASKS['interpret-event'].validOutput({ ...ok, phrase: 'M3 forgot her gear again.' }, ie.input)).toBe('phrase');
    expect(phraseOk('M1 should have packed it', idsIn(ie.input))).toBe(false);
    expect(phraseOk('Ask M9 to drive', idsIn(ie.input))).toBe(false);
  });
  it('a child is suggested only for what the family decided they can own', () => {
    const ok = standIn('interpret-event', ie.input);
    const bad = { ...ok, needs: [{ need: 'ride', status: 'suggest', covered_by: '', suggested_owner: 'M3', basis: ['F1'], lead_days: 0, confidence: 0.5 }] };
    expect(TASKS['interpret-event'].validOutput(bad, ie.input)).toBe('owner');
  });
  it('a "usual" needs the family\'s habit as its basis', () => {
    const bad = { ...standIn('interpret-event', ie.input), needs: [{ need: 'gift', status: 'usual', covered_by: '', suggested_owner: '', basis: ['F2'], lead_days: 0, confidence: 0.5 }] };
    expect(TASKS['interpret-event'].validOutput(bad, ie.input)).toBe('usual-without-habit');
  });
  it('a need an agreement covers is never re-suggested', () => {
    const wc = WORLDS['twin-b-changed'](); const tc = new TokenSpace(wc);
    const p = interpretPack(tc, 'e-tournament', addDays(EVAL_MONDAY, 5));
    const fact = (p.input as { facts: { id: string }[] }).facts[0].id;
    const bad = { ...standIn('interpret-event', p.input), needs: [{ need: 'gear', status: 'suggest', covered_by: '', suggested_owner: '', basis: [fact], lead_days: 1, confidence: 0.6 }] };
    expect(TASKS['interpret-event'].validOutput(bad, p.input)).toBe('resuggests-covered');
  });
  it('a "conflict" must be real: code checks the overlap (or that every adult is busy)', () => {
    const ev = (xe.input as { events: { id: string; title: string }[] }).events;
    const practice = ev.find((e) => /practice/i.test(e.title))!.id, early = ev.find((e) => /dismissal/i.test(e.title))!.id;
    const fake = { interactions: [{ id: 'x1', type: 'conflict', involves: [practice, early], day: 1, severity: 0.5, suggestion: 'ask', evidence: [practice], phrase: '' }] };
    expect(TASKS['cross-event'].validOutput(fake, xe.input)).toBe('conflict-not-real');
    expect(TASKS['cross-event'].validOutput(standIn('cross-event', xe.input), xe.input)).toBeNull();
    expect((standIn('cross-event', xe.input).interactions as unknown[]).length).toBeGreaterThan(0); // Saturday, Wednesday: nobody free
  });
  it('balance is never raised on Today; feedback is respected; budgets hold', () => {
    const co = collabPack(ts);
    const bal = { items: [{ id: 'c1', type: 'rebalance-question', about: ['M1'], venue: 'today', suggestion: 'check-in', evidence: ['M1'], phrase: '' }] };
    expect(TASKS.collaboration.validOutput(bal, co.input)).toBe('balance-on-today');
    const pr = prioritizePack(ts, 'b-maria', [{ id: 'C1', task: 'x', about: [], summary: 'prepare', evidence: [], feedback: 'never' }, { id: 'C2', task: 'x', about: [], summary: 'prepare', evidence: [] }]);
    expect(TASKS.prioritize.validOutput({ decisions: [{ id: 'C1', surface: 'today', rank: 1, reason: 'urgent' }, { id: 'C2', surface: 'today', rank: 2, reason: 'urgent' }] }, pr.input)).toBe('ignores-feedback');
    const many = prioritizePack(ts, 'b-maria', Array.from({ length: 5 }, (_, i) => ({ id: `C${i + 1}`, task: 'x', about: [], summary: 'prepare', evidence: [] })));
    expect(TASKS.prioritize.validOutput({ decisions: Array.from({ length: 5 }, (_, i) => ({ id: `C${i + 1}`, surface: 'today', rank: i, reason: 'urgent' })) }, many.input)).toBe('over-budget');
  });
  it('a meeting agenda over the family\'s time is trimmed by code, in order, never shown over time', () => {
    const mp = meetingPack(ts, [{ id: 'C1', task: 'collaboration', about: ['M1'], summary: 'balance', evidence: ['M1'] }]);
    const long = { agenda: [1, 2, 3, 4].map((k) => ({ id: `a${k}`, candidate: 'C1', kind: 'decide', about: ['M1'], question: 'What works for M1?', minutes: 5, evidence: [] })), skip: [] };
    expect(TASKS['meeting-prep'].validOutput(long, mp.input)).toBeNull();
    const t = trimAgenda(long, mp.input);
    expect(t.minutes).toBeLessThanOrEqual(t.limit);
    expect(t.agenda.map((a) => a.id)).toEqual(['a1', 'a2', 'a3'].slice(0, Math.floor(t.limit / 5)));
    expect(t.deferred.length).toBe(4 - t.agenda.length);
  });
});

describe('caching: shared only when generic, isolated and invalidated when personal', () => {
  it('a token-free classification is shared across households; a personalized answer never is', async () => {
    const generic = { items: [{ id: 'e1', title: 'Picture day' }] };
    expect(TASKS['classify-event'].cache(generic).scope).toBe('generic');
    expect(await fingerprint('classify-event', 'm', generic, 'syn-a')).toBe(await fingerprint('classify-event', 'm', generic, 'syn-b'));
    expect(TASKS['classify-event'].cache({ items: [{ id: 'e1', title: 'P2 birthday' }] }).scope).toBe('household');
    const p = interpretPack(new TokenSpace(B()), 'e-tournament', addDays(EVAL_MONDAY, 5));
    expect(await fingerprint('interpret-event', 'm', p.input, 'syn-a')).not.toBe(await fingerprint('interpret-event', 'm', p.input, 'syn-b'));
  });
  it('a change in agreements, history, prompt version or model changes the key', async () => {
    const pb = interpretPack(new TokenSpace(B()), 'e-tournament', addDays(EVAL_MONDAY, 5));
    const pc = interpretPack(new TokenSpace(WORLDS['twin-b-changed']()), 'e-tournament', addDays(EVAL_MONDAY, 5));
    const p6 = interpretPack(new TokenSpace(WORLDS['twin-b@6w']()), 'e-tournament', addDays(EVAL_MONDAY, 5));
    const f = (x: unknown, m = 'gpt-6-luna') => fingerprint('interpret-event', m, x, 'syn-b');
    expect(new Set([await f(pb.input), await f(pc.input), await f(p6.input), await f(pb.input, 'gpt-6.1-terra')]).size).toBe(4);
  });
  it('personalized answers expire (1–30 days); classifications last a year', () => {
    for (const t of ['interpret-event', 'cross-event', 'proactive-prep', 'collaboration', 'meeting-prep', 'pattern-discovery', 'prioritize'] as const) {
      const ttl = TASKS[t].cache({}).ttlDays;
      expect(TASKS[t].cache({}).scope, t).toBe('household');
      expect(ttl, t).toBeGreaterThanOrEqual(1); expect(ttl, t).toBeLessThanOrEqual(30);
    }
  });
});

describe('quality: different families, changed circumstances, more knowledge', () => {
  const standin = async (id: string) => { const w = WORLDS[id](); const r = await runEngine(w, async (task, input) => ({ output: standIn(task, input), source: 'standin' })); return grade(w, r.recs); };
  it('the deterministic engine (V21 today) is restrained but can\'t tell the twins apart: the gap AI must close', () => {
    const g = Object.fromEntries(Object.keys(WORLDS).map((id) => [id, grade(worlds[id], recsFromRules(worlds[id]))]));
    expect(g['twin-b'].score).toBeLessThan(0.5);
    for (const c of CONTRASTS) expect(contrast(g[c.a], g[c.b], c.expect).every((x) => !x.pass), c.desc).toBe(true);
    expect(g['twin-a-quiet'].score).toBe(1); // restraint is right on a quiet week
  });
  it('the pipeline (with the stand-in) differentiates the twins, adapts to change and improves with history', async () => {
    const g: Record<string, Awaited<ReturnType<typeof standin>>> = {};
    for (const id of Object.keys(WORLDS)) g[id] = await standin(id);
    // The stand-in has no notion of recency, so the obsolete-routine contrast is left to the model (it must show it).
    for (const c of CONTRASTS.filter((x) => x.b !== 'twin-b-routine')) expect(contrast(g[c.a], g[c.b], c.expect).every((x) => x.pass), c.desc).toBe(true);
    const l = LONGITUDINAL.map((id) => g[id].score);
    expect(l[0]).toBeLessThan(l[1]); expect(l[1]).toBeLessThanOrEqual(l[2]);
    for (const id of Object.keys(WORLDS)) expect(g[id].restraintOk, id).toBe(true);
  });
  it('every rubric is about outcomes and has both kinds of expectation where it should', () => {
    for (const [id, r] of Object.entries(RUBRICS)) expect(r.expect.length, id).toBeGreaterThan(0);
    expect(RUBRICS['twin-a'].expect.filter((e) => e.kind === 'must-not').length).toBeGreaterThanOrEqual(3);
  });
});

describe('open-ended pattern discovery: code re-tests every claim', () => {
  const rows = B().observations.map((r) => ({ id: r.key, weeks: r.weeks }));
  const t = (subject: string, object: string, relation: Hypothesis['relation'] = 'more-likely-when', rs = rows) => testHypotheses(rs, [{ subject, object, relation }])[0];
  it('keeps the real pattern after correcting for every comparison the model could have made', () => {
    const r = t('late-work', 'trash-late');
    expect(r.supported, r.why).toBe(true);
    expect(r.pAdjusted).toBeLessThanOrEqual(DISCOVERY.alpha);
    expect(r.why).toMatch(/after 150 comparisons/); // 6 rows → 30 ordered pairs × 5 relations
  });
  it('rejects a coincidence, an always-true row, and patterns with too little evidence', () => {
    expect(t('late-work', 'asks').supported).toBe(false);
    expect(t('practice', 'trash-late').supported).toBe(false);
    const short = rows.map((r) => ({ ...r, weeks: r.weeks.slice(-6) }));
    expect(t('late-work', 'trash-late', 'more-likely-when', short).why).toMatch(/only 6 weeks|supporting weeks/);
  });
  it('a pattern that would be significant alone is rejected once multiple comparisons are counted', () => {
    const lone = testHypothesis(rows.find((r) => r.id === 'late-work')!.weeks.slice(-12), rows.find((r) => r.id === 'trash-late')!.weeks.slice(-12), { relation: 'more-likely-when' });
    const inFamily = t('late-work', 'trash-late', 'more-likely-when', rows.map((r) => ({ ...r, weeks: r.weeks.slice(-12) })));
    expect(lone.p).toBeLessThan(0.05);
    expect(inFamily.supported).toBe(false);
  });
  it('contradictions count: a pattern that stopped holding lately, or is contradicted too often, is rejected', () => {
    const late = rows.find((r) => r.id === 'late-work')!.weeks;
    const stopped = late.map((x, i) => (i >= 16 ? 0 : x));
    const trash = rows.find((r) => r.id === 'trash-late')!.weeks.map((x, i) => (i >= 16 ? 0 : x));
    const recentOff = [...rows.filter((r) => r.id !== 'trash-late'), { id: 'trash-late', weeks: trash.map((x, i) => (i >= 16 && late[i] ? 0 : x)) }];
    const r1 = t('late-work', 'trash-late', 'more-likely-when', recentOff.map((r) => (r.id === 'late-work' ? r : r)));
    expect(r1.supported).toBe(false);
    const flaky = [...rows.filter((r) => r.id !== 'trash-late'), { id: 'trash-late', weeks: late.map((x, i) => (x && i % 2 ? 0 : x)) }];
    expect(t('late-work', 'trash-late', 'more-likely-when', flaky).supported).toBe(false);
    void stopped;
  });
  it('practical significance: a statistically clear but tiny difference is not a pattern', () => {
    const n = 200; const a = Array.from({ length: n }, (_, i) => (i % 2)); const b = Array.from({ length: n }, (_, i) => (i % 2 ? (i % 10 < 6 ? 1 : 0) : (i % 10 < 4 ? 1 : 0)));
    const r = testHypotheses([{ id: 'a', weeks: a }, { id: 'b', weeks: b }], [{ subject: 'a', object: 'b', relation: 'more-likely-when' }])[0];
    expect(r.supported).toBe(false);
    expect(r.why).toMatch(/too small to matter|lift/);
  });
});

describe('the real V21 screens, opt-in', () => {
  const people = (w: ReturnType<typeof B>) => w.household.members.map((m) => ({ id: m.id, firstName: m.firstName, kind: m.kind === 'adult' ? 'adult' as const : 'child' as const }));
  it('without an engine view, Today and the meeting are exactly as before', () => {
    const w = B(); const inp = { s: w.state, monday: w.monday, today: w.today, people: people(w) };
    expect(buildTodayV21(inp).matters.some((m) => m.kind === 'suggestion')).toBe(false);
    expect(carryForward(inp).some((c) => c.kind === 'agenda')).toBe(false);
  });
  it('with one, Today shows grounded suggestions (with "Why?") and the meeting shows the agenda; "Got it" puts one away', async () => {
    const w = B(); const r = await runEngine(w, async (task, input) => ({ output: standIn(task, input), source: 'standin' }));
    const view = engineView(w, r, 'standin');
    const s = withEngine(w.state, view);
    const inp = { s, monday: w.monday, today: w.today, people: people(w) };
    const sug = buildTodayV21(inp).matters.filter((m) => m.kind === 'suggestion');
    expect(sug.length).toBeGreaterThan(0);
    expect(sug.every((m) => (m.why ?? []).length > 0 && !/\b[MESADFHRP][0-9]+\b/.test(m.title + (m.why ?? []).join(' ')))).toBe(true);
    expect(carryForward(inp).filter((c) => c.kind === 'agenda').length).toBeGreaterThan(0);
    const after = markSeen(s, 'b-maria', sug[0].key, w.today);
    expect(buildTodayV21({ ...inp, s: after }).matters.some((m) => m.key === sug[0].key)).toBe(false);
  });
  it('the Lab never calls a model: no fetch or provider code in the Lab, the engine, the stand-in or the view', () => {
    for (const f of ['src/components/intel/LabApp.tsx', 'src/lib/intel/engine.ts', 'src/lib/intel/eval/standin.ts', 'src/lib/intel/view.ts', 'src/lib/intel/context.ts'])
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/fetch\(|openai\.com|OPENAI_API_KEY|openAiProvider/);
    expect(readFileSync('src/components/intel/LabApp.tsx', 'utf8')).toMatch(/Scripted stand-in \(NOT AI\)/);
    expect(readFileSync('src/lab/intelligence-lab.astro', 'utf8')).toMatch(/robots="noindex" tracking=\{false\}/);
  });
});

describe('the Lab requires real owner authorization, and is not in production builds', () => {
  it('the browser lets the Lab reach Supabase only to sign in and check the owner role: no household table or function', () => {
    const h = readFileSync('public/_headers', 'utf8');
    for (const path of ['/preview/intelligence-lab', '/preview/intelligence-lab/', '/preview/intelligence-lab/*']) {
      const block = h.split(/\n(?=\/)/).find((b) => b.split('\n')[0].trim() === path)!;
      expect(block, path).toBeTruthy();
      const connect = block.match(/connect-src ([^;]+)/)![1].trim().split(/\s+/);
      expect(connect).toEqual(["'self'", 'https://uvqhmlqwmgnohhduttip.supabase.co/auth/v1/', 'https://uvqhmlqwmgnohhduttip.supabase.co/rest/v1/rpc/admin_whoami']);
      expect(block).toMatch(/frame-ancestors 'none'/);
      expect(block).toMatch(/Cache-Control: no-store/);
    }
  });
  it('the Lab gate asks the database only who is signed in (admin_whoami), and the Lab reads only bundled synthetic data', () => {
    const gate = readFileSync('src/components/admin/AdminGate.tsx', 'utf8');
    expect([...gate.matchAll(/adminRpc<[^>]*>\(s, '([a-z_]+)'/g)].map((m) => m[1])).toEqual(['admin_whoami']);
    expect(gate).not.toMatch(/adminSelect\(/);
    const lab = readFileSync('src/components/intel/LabApp.tsx', 'utf8');
    expect(lab).toMatch(/import\.meta\.glob\('\.\.\/\.\.\/\.\.\/evals\/intel\/cache\/\*\.json'/);
    expect(lab).not.toMatch(/adminRpc|adminSelect|accountRpc|supabase-config|createClient/);
  });
  it('opens only for a database-confirmed owner (fail-closed)', async () => {
    const { labAllowed } = await import('../src/components/intel/LabGate');
    expect(labAllowed({ role: 'owner', databaseReady: true })).toBe(true);
    expect(labAllowed({ role: 'helper', databaseReady: true })).toBe(false);
    expect(labAllowed({ role: null, databaseReady: false })).toBe(false); // admin functions missing: closed, not open
    expect(labAllowed({ role: 'owner', databaseReady: false })).toBe(false);
  });
  it('loads its code and data only after the check, and its route is not a page', () => {
    const gate = readFileSync('src/components/intel/LabGate.tsx', 'utf8');
    expect(gate).toMatch(/lazy\(\(\) => import\('\.\/LabApp'\)\)/);
    expect(gate).toMatch(/labAllowed\(ctx\)/);
    expect(readFileSync('src/lab/intelligence-lab.astro', 'utf8')).toMatch(/<LabGate client:only="react" \/>/);
    const fs = require('node:fs') as typeof import('node:fs');
    expect(fs.existsSync('src/pages/preview/intelligence-lab.astro')).toBe(false);
  });
  it('the route is injected only when explicitly enabled or on a non-production preview branch', async () => {
    const { labEnabled } = await import('../lab-enabled.mjs');
    expect(labEnabled({})).toBe(false);
    expect(labEnabled({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main' })).toBe(false);
    expect(labEnabled({ CF_PAGES: '1', CF_PAGES_BRANCH: 'claude/dreamy-mendel-vhttkn' })).toBe(true);
    expect(labEnabled({ PUBLIC_INTEL_LAB: 'true' })).toBe(true);
  });
});

describe('individual consent and visibility in household reasoning', () => {
  const withConsent = (consent: { personalCalendars: string[]; shareAvailability: string[] }) => ({ ...B(), consent });
  const busyOf = (w: ReturnType<typeof B>) => {
    const ts = new TokenSpace(w);
    const p = crossPack(ts);
    return { busy: (p.input as { busy: { member: string }[] }).busy.map((b) => ts.refs.get(b.member)?.ref), ts, p };
  };
  it('an adult\'s busy time is used for the family only with both of their consents', () => {
    expect(new Set(busyOf(B()).busy)).toEqual(new Set(['b-maria', 'b-luis']));
    expect(busyOf(withConsent({ personalCalendars: ['b-maria', 'b-luis'], shareAvailability: ['b-maria'] })).busy.every((m) => m === 'b-maria')).toBe(true);
    expect(busyOf(withConsent({ personalCalendars: ['b-maria'], shareAvailability: ['b-maria', 'b-luis'] })).busy.every((m) => m === 'b-maria')).toBe(true);
    expect(busyOf(withConsent({ personalCalendars: [], shareAvailability: [] })).busy).toEqual([]);
  });
  it('without Luis\'s consent, nothing about his calendar reaches any pack or any "Why?"', async () => {
    const w = withConsent({ personalCalendars: ['b-maria'], shareAvailability: ['b-maria'] });
    const ts = new TokenSpace(w);
    const luis = ts.member('b-luis');
    const packs = [interpretPack(ts, 'e-tournament', addDays(EVAL_MONDAY, 5)), crossPack(ts), collabPack(ts)];
    for (const p of packs) {
      const facts = ((p.input as { facts?: { fact: string; member: string }[] }).facts ?? []).filter((f) => f.fact === 'adult-unavailable');
      expect(facts.some((f) => f.member === luis)).toBe(false);
    }
    const r = await runEngine(w, async (task, input) => ({ output: standIn(task, input), source: 'standin' }));
    expect(JSON.stringify(r.recs.flatMap((x) => x.why ?? []))).not.toMatch(/Luis (works|is busy)/);
  });
  it('one adult\'s private memory never enters household context', () => {
    const w = B();
    w.memory = [...w.memory, { category: 'occasion', subject_key: 'event-occurred:series:secret', member_id: null, visible_to: 'u-luis', content: { anchor: '3' }, status: 'observed', source: 'stats', cadence: 'weekly', confidence: 0.9, support: 6, contradict: 0, first_seen: '2026-10-01', last_seen: '2026-11-25', review_after: '2026-12-23' }];
    const ts = new TokenSpace(w);
    for (const p of [crossPack(ts), collabPack(ts), interpretPack(ts, 'e-tournament', addDays(EVAL_MONDAY, 5))]) expect(JSON.stringify(p.input)).not.toMatch(/secret|weekly:3/);
  });
});

describe('the evaluation is frozen before live inference', () => {
  it('prompts, households (including held-out), context code, rubrics, grading and gates match docs/intelligence/EVAL_FREEZE.json', async () => {
    const { checkFreeze } = await import('../scripts/intel-freeze.mjs');
    const r = await checkFreeze();
    expect(r.moved).toEqual([]);
  }, 60_000);
  it('the runner refuses --live when anything moved', () => {
    expect(readFileSync('scripts/intel-eval.mjs', 'utf8')).toMatch(/const fz = await checkFreeze\(\);\n\s+if \(!fz\.ok\) \{/);
  });
});
