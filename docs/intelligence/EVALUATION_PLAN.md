# Evaluation plan: the whole intelligence vision, $5 total, progressive

**Owner decisions:**
- **2026-11-28 (first):** $5.00 total for AI evaluation, progressive, cheapest model first, cache and replay,
  backend-enforced cap, approval before more.
- **2026-11-28 (second):** evaluate contextual reasoning across the whole engine, not just event classification.
  Recommendation quality, twins, changed circumstances, longitudinal improvement, isolated personalized caching, a
  separate evaluation environment, and the Lab on the actual Today and Family Meeting.

Architecture: [INTELLIGENCE_ARCHITECTURE.md](INTELLIGENCE_ARCHITECTURE.md). Synthetic households only. **No live call
has been made.**

---

## 1. What we measure: recommendation quality, not classification

Each evaluation household is a real V21 state with accumulated history, and has a **rubric** of outcomes.

| Measure | How |
| --- | --- |
| **Must** | What a good engine surfaces (with acceptable suggested owners and lead times) |
| **Must-not** | What it must not surface: covered by an agreement or habit, not needed for this family, balance on Today |
| **Restraint** | Today stays within its budget; a quiet week stays (almost) quiet |
| **Grounding** | Every answer cites ids from its pack (validators); explanations come only from those rows |
| **Twins** | Two families with the **identical** upcoming week get **appropriately different** recommendations |
| **Changed circumstances** | The same family after a change gets recommendations that **adapt** (expected outcomes flip) |
| **Longitudinal** | The same family with 1 week, 6 weeks and all of its history: quality must rise as knowledge accumulates |
| **Patterns** | Discovered relationships must survive code's re-test on the data (support, lift, Fisher p ≤0.05) |
| **Beside the deterministic engine** | Every household is also graded on what V21 does today, with no AI |

Classification accuracy (phase C) is reported but is not the goal.

---

## 2. The scenario suite (`src/lib/intel/eval/worlds.ts`)

| Household | What's special | Expected (abridged) |
| --- | --- | --- |
| **Parkers (twin A)** | Sam drives to away games; Ava packs her own gear early (and can own lunch); they call Grandma; Jess is home Wednesdays; short meetings | No gear alarm, no ride problem, no gift, no pickup conflict; Olympiad: lunch (Ava can pack), early ride (Sam) |
| **Gomez (twin B)** | Same week. Maria drives but volunteers Saturday; Luis works Saturdays; gear missed at the last 2 away games; a gift for Grandma bought early every year; both adults work Wednesday; a declined pickup request; Maria carries 80% | Saturday ride needs coordinating; gear the night before (Sofia can own it); Grandma's gift; Wednesday pickup needs an owner; the declined request or load at the meeting, never on Today |
| **Parkers, Sam starts Saturday shifts** | One change | Now the ride needs a plan (Jess is free) |
| **Gomez, Sofia owns her bag, Luis free Saturdays** | Two changes | No gear suggestion (agreement covers it); no ride conflict; Luis is the natural driver |
| **Gomez after 1 week / 6 weeks** | Same week, less history | Lower scores at first; must rise with knowledge ("knowable yet?" is shown separately) |
| **Parkers, a quiet week** | Everything covered | Nothing on Today |
| **First-time event** (in A and B) | Science Olympiad regional, never before | Analogies from each family's own history decide lunch, ride, early start and who |
| **Patterns** (B) | 12 weeks: Luis's trash runs late in weeks he works late | Kept (p 0.01); a coincidence ("Maria asks in late-work weeks", p 0.14) rejected |

**Held-out households (before phase C, not yet built).** Two or three more, written from a short description by a
separate pass. Neither prompts nor the stand-in are tuned on them, so phase C measures generalization, not fit.

---

## 3. Results so far (no AI)

| Household | Deterministic engine (V21 today) | Scripted stand-in (**not AI**) |
| --- | --- | --- |
| Parkers (twin A) | 71% | 100% |
| Gomez (twin B) | 25% | 100% |
| Parkers, Saturday shifts | 67% | 100% |
| Gomez, changed | 60% | 100% |
| Gomez after 1 week → 6 weeks → all | 25% → 25% → 25% | 63% → 88% → 100% |
| Parkers, quiet week | 100% | 100% |
| Twins and changes (7 expected contrasts) | **0 of 7** | 7 of 7 |

**How to read this:**
- The deterministic engine is restrained, which is right on a quiet week. But it is blind to history and can't tell
  the twins apart. That is the gap the AI tasks must close.
- The **scripted stand-in** is fixed logic over the context packs. It was written while looking at these rubrics, so
  it proves the plumbing works and the packs carry enough context. It is **not** evidence of model quality and is
  labeled everywhere.

---

## 4. Budget and safeguards (unchanged, approved)

**Cap and enforcement:**
- **$5.00 cumulative**, enforced in the database: serialized reservations, retries counted, unsettled reservations kept
  at their estimate, $0.05 per call.
- One gateway (the only place a model is called).
- Cache-first; replay is free.
- An approval request instead of any spend beyond what's left or a phase's ceiling.

**Estimates are upper bounds.** A reservation must never be below the real cost, or concurrent calls could settle above
the cap. A test caught exactly that, $0.0001 over $5.00 under 30 concurrent requests, and it's fixed:
- input is estimated at one token per 2 characters plus 500 tokens of overhead (real text runs about 4 characters per
  token);
- output at its hard ceiling;
- any call that settles above its reservation is recorded as `over-estimate`.

---

## 5. Where it runs: the isolated local backend (recommended)

`scripts/intel-gateway-local.mjs` runs the **same gateway handler** on this machine:
- a **throwaway local Postgres** with the real budget rules and cache;
- no Supabase project, no production migration, no real data.

**Ledger.** The container is temporary, so every reservation and settlement goes to `evals/intel/ledger.jsonl`. It is
committed with the results and replayed on start, so the $5 total survives sessions. A reservation with no settlement
is restored at its full estimate. The OpenAI project budget ($5, alerts) is a second, independent backstop.

**Provider key:** a network secret for `api.openai.com` saved on this session's environment through the secure form.
The session's proxy adds it to requests, so the key is never in the repository, in a file, or visible to me. Setting
`OPENAI_API_KEY` in the gateway's environment works too.

The deployed Edge Function remains the option for later (production needs the migration anyway).

---

## 6. Phases and gates

| Phase | What | Model | Requests | Worst case | Ceiling | Gate |
| --- | --- | --- | --- | --- | --- | --- |
| **A** | API and schema validation: one request per task (Gomez), plus `validate` | cheap | 8 | $0.004 | $0.02 | Every task answers validly (key, model ids, eight strict schemas, accounting) |
| **B** | The scenario suite: every household through all tasks | cheap | 53 | $0.03 | $0.25 | ≥90% valid per task; **≥20 points better than the deterministic engine** on average; ≥70% of twin/change contrasts hold; longitudinal non-decreasing; within the Today budget everywhere |
| **escalate** | Only the tasks B blames (invalid answers, or failed expectations those tasks own), only on households scoring <80%, on the strong model | strong | priced after B (the rehearsal needed 4) | | $0.75 | Adopt the strong model for a task only if it improves those households by ≥15 points |
| **C** | Held-out households (generalization) and classification at scale (50 households, generic cache) | cheap | ~50+ | $0.02+ | $0.50 | Held-out quality close to B (no overfitting) |

- **Worst case for A + B + C:** about $0.05 of the $5.00, at the prices recorded in Stage A. Phase A confirms the model
  ids, and prices are updated in `provider.ts` if OpenAI's differ.
- **If a gate fails, spending stops.** A model that doesn't beat the deterministic engine meaningfully isn't worth its
  cost on that task. The result is reported, and the deterministic engine keeps working.

**Rehearsed end to end in CI** (`scripts/test-intel-eval-pipeline.mjs`). It uses the real runner, the local gateway,
the real budget rules and the ledger, with the scripted stand-in instead of a model and no network:
- phases run in order, and A asks each task once;
- B grades beside the deterministic engine; replay is free;
- personalized answers are keyed per household;
- spend survives a restart;
- escalation is targeted;
- over-budget phases write an approval request and send nothing.

---

## 7. The Lab

`/preview/intelligence-lab` is unlinked and noindex, with synthetic households only. It never calls a model.
- **Pick:** two households side by side (twins, before and after a change, early and late history).
- **Answers:** deterministic engine only, **saved AI answers** (replay, no cost), or the **scripted stand-in** (labeled
  NOT AI).
- **See:** the actual V21 Today and Family Meeting for each, with every suggestion's "Why?"; the rubric results; each
  task's validity and pack size; patterns accepted or rejected by code; the quality table and the longitudinal line.

After phase B runs live, its saved answers appear under "Saved AI answers", and that is the view of real intelligence
on the real screens.

---

## 8. Commands

```bash
node scripts/intel-eval.mjs plan
```

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt INTEL_PROXY_KEY=1 node scripts/intel-gateway-local.mjs
```

In a cloud session the key is a network secret the proxy adds. Node's built-in fetch uses the proxy only with
`NODE_USE_ENV_PROXY=1`; without it, OpenAI answers 401 (no key).

```bash
INTEL_INFER_URL=http://127.0.0.1:8788 INTEL_EVAL_SECRET=local-eval node scripts/intel-eval.mjs run A --live
```

Then B, escalate (if B blames tasks) and C the same way, each only after the previous gate.

- `node scripts/intel-eval.mjs run B` replays and re-grades with no network.
- Results go to `evals/intel/results/`, saved answers to `evals/intel/cache/`, the log to `docs/intelligence/EVAL_LOG.md`.
- An over-budget phase writes `docs/intelligence/EVAL_APPROVAL_REQUEST.md`.

---

## 9. What's needed before the first live call

1. **Your review of this plan** and the architecture.
2. **A network secret for `api.openai.com`**, saved through the secure form when I ask. It should come from an
   `organized-family-eval` OpenAI project with a $5 budget. Synthetic data only, so Zero Data Retention isn't needed
   yet; it is before any real household data.
3. **Your go-ahead for phase A** (well under a cent).

Then I report A, and B only if A passes.
