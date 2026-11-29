# Round 4: corrections, independent evaluation, and pilot readiness (2026-11-29)

Part 1 was written and frozen (docs/intelligence/EVAL_FREEZE.json) **before** any inference in this round.

## Part 1: corrections and the frozen evaluation

### Locked earlier results (unchanged)

| File | Scoring |
| --- | --- |
| `evals/intel/results/B-v1-locked.json` | v1 snapshot |
| `evals/intel/results/B-v2-locked.json` | v2 timeline |
| `evals/intel/results/B-v3-locked.json` | v3 six dimensions (sha256 `01f277e2…`) |

### Corrections (owner-approved)

1. **Changed routines** (world.ts → `currentOwner`, `CHANGE`).
   - **Weighting:** every past occurrence counts with a weight that halves every 3 occurrences back, so recency and
     frequency are weighed together and contradicting occurrences reduce confidence.
   - **New habit:** the recent owner becomes the habit when their run carries ≥ 65% of the weight and is more than a
     one-off (≥ 2). There is no fixed occurrence count.
   - **Contradicted habit:** a long habit contradicted by the latest occurrences is no longer asserted.
   - **Agreements** still override any habit.
   - **Examples:** five recent Luis drives after eight older Maria drives = Luis. Two recent after three older = noticed,
     not yet established.
2. **Validation per recommendation** (tasks.ts → `repairOutput`). Each item is checked with the task's own validator,
   alone. Invalid items are dropped and recorded; the rest of the answer is kept, provided its shared fields (evidence,
   phrase) are still valid.
3. **One identity per recommendation for its whole lifecycle** (`needKey`, carried as `id`).
   - Already shown (Today, tomorrow, or an upcoming agenda) = not shown on Today again unless due today.
   - Today and "tomorrow" are one daily surface, and nothing on it is also on the agenda.
   - An agenda question about an event that is on the daily surface is the same thing.
4. **Day-before checkpoints** (scoring.ts → `checkpointsV4`), and **Parkers memory stages** (1 week and all history).
   The 6-week Parkers stage was dropped to stay within the approved $0.03. Memory is judged **within each family**:
   - on average, full memory personalizes better than 1 week;
   - no family's overall score drops by more than 0.1 with more memory.

   This replaces the confounded "thin vs rich households" check.
5. **The one free adult may be suggested** (grade.ts → recsFromAi, view.ts):
   - "Jess is free then" is a fact (`available`).
   - "Could Jess handle the ride? Jess is free then." is a suggestion (`suggestedBy: availability`).
   - "Jess will…" appears only with an agreement.

   Availability never creates a habit or a responsibility.

Scoring v3 itself is unchanged.

### Independent, unseen evaluation (phase U)

- **Generation:** `src/lib/intel/eval/unseen.ts` generates 10 households from a **sealed random seed**
  (`evals/intel/unseen/SEED`, written by `scripts/intel-unseen-seed.mjs`). Its hash is in the freeze manifest; the seed
  and the households it generates were not printed or viewed before the evaluation. Development used only the public
  seed `dev`.
- **Expectations come from each household's ground truth**, decided by the generator: who really drives now and whether
  that changed, who is really busy (including busy time not shared with the app), each child's capabilities, gift
  habits, unfamiliar events and whether they need transport. They are never derived from the deterministic engine or a
  model.
- **What the app can't know is recorded as ambiguous**, not scored. Examples: an adult who didn't share their calendar,
  or a birthday with no history and no decision.
- **Tags:** usefulness, personalization, coordination, adaptation (an obsolete routine), unfamiliar events (with and
  without transport), restraint.
- **Memory:** each household is also run without memory (same family and week, no history) on Monday and Friday.
- **Checkpoints with memory:** Monday, Tuesday and Friday.
- **Pre-registered gate:**
  - the B thresholds (usefulness ≥ 80%, personalization ≥ 70%, grounding ≥ 90%, timing ≥ 70%, restraint ≥ 90%);
  - ≥ +20 points over the deterministic engine;
  - no duplicates;
  - no speculation;
  - Today budget held;
  - personalization with memory above the same households without it.
- **Limits of the claim:**
  - The generator's situation types (away days, pickups, birthdays, unfamiliar events, declined requests) were
    designed by the same team as the engine. So this tests generalization to new families and combinations, not to
    new kinds of situations.
  - The probabilities of Saturday shifts and routine changes were raised on the dev seed so that coordination and
    adaptation get enough tests. That choice was made before any model call.

**Budgets (gateway hard caps on actual spend):**
- Phase B: $0.03;
- held-out: $0.05;
- unseen: $0.10;
- the cumulative cap stays $5.00.

---

## Data isolation: the server-side audit (item 11)

The browser policy is defense in depth, not an authorization boundary. What actually stands between each piece and
production household records:

| Component | Production credentials it holds | Can it read or change real household records? |
| --- | --- | --- |
| Evaluation runner, gateway, ledger, cache (`scripts/intel-eval.mjs`, `scripts/intel-gateway-local.mjs`) | None. A throwaway local Postgres (`intel_eval_local`) and synthetic households. The container has no Supabase URL, service key or database credentials in its environment. Its only injected secret is the OpenAI key, and only for `api.openai.com` (environment settings, checked 2026-11-29). | **No.** There is no route to the production database. |
| Production Supabase project | No inference function is deployed: none of the 25 Edge Functions is `intel-infer`. No `intel_*` tables exist (the intelligence migrations were never applied). | Not applicable: nothing of the evaluation exists in production. |
| The Lab's households and answers | Bundled at build time from the repository (synthetic worlds, the sealed unseen seed, saved answers). | **No.** It reads no database. |
| **The Lab's sign-in** | It signs the owner into the **production** Supabase project, then calls `admin_whoami`. | **Server-side, that token is the owner's full session.** Household tables are protected by membership-based row security (no admin bypass; checked in `pg_policy`). But security-definer admin functions callable with an admin's token do read or change family and Club data: `club_admin_members`, `club_admin_fulfillment_bundle`, `club_admin_access_grant/revoke`, `demo_rivera_reset`… |

**What prevents misuse today:**
1. The Lab's code calls only `admin_whoami` (tested).
2. The browser blocks every other Supabase path on the Lab page (tested end to end).
3. **New this round:** once the owner is confirmed, the Lab revokes the session (`/auth/v1/logout`) and clears it from
   the browser before rendering, so it holds no credential while you use it. A reload asks for sign-in again.

**What remains true:**
- **Revoked tokens:** an access token minted at sign-in stays cryptographically valid until it expires (about an hour)
  even after revocation, as with any Supabase session.
- **Same project:** the Lab's authentication still lives in the production project.
- **Conclusion:** the Lab is isolated by design and by its code and browser policy, **not** by a server boundary.

**Recommendation (needs your action, not mine):** put the Lab behind an access layer that has nothing to do with the
production database, then remove Supabase sign-in from the Lab entirely:
- either Cloudflare Access on the Pages **preview** deployments (one setting in Cloudflare: Pages → Settings → Access
  policy, owner email only);
- or a separate, empty Supabase project used only for the Lab's sign-in.

Either one makes "the Lab cannot reach production household records" true at the server.

A further note: this agent session has your Supabase connector. The evaluation code never uses it; I used it only for
the read-only metadata queries above (policies, function list), no row data. For a pilot, keep evaluation sessions
separate from sessions with production connectors.

---

## Part 2: results (run on the frozen engine; nothing changed after seeing them)

**Spent this round: $0.1370.**

| Run | Calls | Spent | Approved cap |
| --- | --- | --- | --- |
| Phase B rerun | 88 | $0.0269 | $0.03 |
| Held-out | 53 | $0.0164 | $0.05 |
| Unseen | 268 | $0.0686 | $0.10 |
| Stronger model, 9 calls | 9 | $0.0252 | own cap $0.04 |

**Total to date $0.2252 of $5.00.** Every call stayed inside its provable bounds. Answer validity was 100% on every task
in every run (per-item validation).

### Phase B (tuned households): gate not passed

- personalization 68% (needs 70%);
- timing 67% (needs 70%);
- the obsolete-routine household failed.

| Household | Score | Note |
| --- | --- | --- |
| Gomez | 97% | |
| Parkers, Saturday shifts | **100%** (was 60%) | The owner-state rule fixed it. |
| Gomez, changed | 98% | |
| Gomez, 1 week | 81% | |
| Gomez, 6 weeks | 80% | |
| Quiet week | **100%** | |
| Obsolete routine | 59% | |
| Parkers | 70% | |
| Parkers, 1 week | 70% | |

Duplicates 0 everywhere.

**Memory:** within families, Gomez personalization goes 60% → 80% → 100%. The Parkers are flat at 50% (their one
personal miss, the Olympiad ride, is a reasoning failure, not a memory one).

### Held-out pair: gate passed

| Household | Score | Notes |
| --- | --- | --- |
| Okafors | **100%** | Concert ride with Grandma Ada; the field-trip lunch the night before. No outfit alarm, no dentist prep. |
| Lindqvists | **90%** | Wednesday practice vs. dinner raised on time; Saturday rides to the meeting; no bag alarm. The robotics ride was anticipated with Maja but never delivered. |

Both were +67 points over the deterministic engine, with no duplicates.

**Caveat:** their descriptions were seen during development, so this is weak evidence of generalization.

### Independent unseen set (10 families, sealed seed): gate not passed

| | With memory | Without memory | Deterministic |
| --- | --- | --- | --- |
| Overall | **76%** | 68% | 34% |
| Usefulness | 72% (needs 80%) | 76% | |
| Personalization | 55% (needs 70%) | 24% | |
| Grounding | 97% | 76% | |
| Timing | **44%** (needs 70%) | 53% | |
| Restraint | 98% | 90% | |

| Test type (with memory) | Passed |
| --- | --- |
| Restraint | **17 / 17** |
| Personalization | 8 / 10 |
| Coordination | 3 / 7 |
| Unfamiliar events | **0 / 5** |
| Adaptation (obsolete routine) | not tested (no household drew it) |

- Duplicates 0, repeats 0, speculation 0. 2 situations recorded as ambiguous.
- All 3 quiet families scored 100% with memory.
- **Memory helps:** personalization 24% → 55%, grounding and restraint up. Usefulness and timing are slightly *lower* with
  memory, because of defect 1 below.

### Every failure, classified

**Engineering defects (ours):**
1. **The meeting after the event, plus repetition.**
   - Prioritization may send an item to a Family Meeting that comes **after** the item is due (a Saturday ride raised at
     Sunday's meeting).
   - My round-4 repetition rule then counts that agenda placement as "already shown" and holds the item when it
     becomes due.
   - Result: needs that were correctly anticipated never reached the family. This is the main cause of the unseen
     timing (44%) and coordination (3/7) failures.
2. **The availability prompt suppresses rides.** "A ride needs coordinating only when nobody is free" (my wording) makes
   the model leave out rides whenever an adult is free, including for events the family has never done. This causes all
   5 unfamiliar-event failures and both Olympiad ride misses. **Confirmed by the stronger model making the identical
   omission on identical packs.**
3. **Coverage by need name, not need family:** an agreement to pack the bag doesn't stop a "packed bag" suggestion.
   Obsolete-routine household.
4. **"Usual" without naming who isn't filled from the cited fact.** Obsolete-routine household.
5. **A school-day event at school treated as needing transport:** performances count as transport events in our
   adults-needed rule. "Art show at school", unseen household 5.
6. **Habit facts ignore recent misses:** "usually packs the kit" survives two missed games, which invites the model to
   say "usual". Contributes to 2 kit failures.

**Model limitations (cheap model; the stronger model did no better on any of them):**
- A kit missed the last two times called "usual" (2 households).
- A declined request between the adults not raised (2 of 3 households with one).
- A correct suggestion dropped by prioritization as "already handled" (unseen household 5).
- Owners left blank when the history names one.

**Genuinely ambiguous:**
- Should "the usual driver will take them" be said for an **unfamiliar** away event (unseen household 6)? Silence
  respects restraint; a check-in may prevent a miss.
- Two unseen situations where the app could not know the truth: unshared calendars, and a birthday with no history.
  These were not scored.

### Stronger model, same packs, same scoring (item 12)

Same nine cases, both models:
- **Passed (1 of 9):** with thin history, the stronger model stayed quiet about a gift instead of suggesting an RSVP and
  a generic gift.
- **Failed in both (8 of 9):**
  - the Olympiad ride (twice);
  - the routine owner;
  - the Olympiad lunch owner;
  - both unfamiliar-event rides;
  - the missed kit;
  - the declined request.

At about 10× the price per call, it is not the remedy. The failures trace to our prompt and pipeline (defects 1, 2, 6),
which constrain both models alike.

## Pilot readiness

**Not ready for a real-family pilot yet.** Close, and the remaining work is ours, not the model's.

**Ready:**
- **Restraint and mental load:** quiet weeks are perfect in every set; no duplicates, repeats or speculation; Today
  stayed within its limit everywhere; unseen restraint 98%.
- **Grounding:** 97% unseen. Every suggestion's "Why?" comes from the family's own rows.
- **Validity:** 100% (per-item validation).
- **Honesty about ownership:** free, suggested, asked and agreed are kept apart, and cards say "Could Luis…?", never
  "Luis will".
- **Cost:** about $0.002 per household per simulated day, so a daily engine costs about $0.06 a month before caching,
  far below $0.40.
- **Consent:** availability only from adults who share it, and private memory excluded.

**Blocking, all engineering (each found by the independent set, not by tuning):**
1. Items routed to a meeting that comes after their due date, plus repetition holding them back (defect 1). This is the
   biggest: it costs timing and usefulness exactly where families need help.
2. The availability prompt that suppresses rides for unfamiliar events (defect 2).
3. Need-family coverage, "usual" owners, the at-school rule, and recent misses in habits (defects 3–6).

Then re-run on a **new** sealed set: this one has now been seen.

**Also required before any pilot:**
- **Lab isolation at the server:** Cloudflare Access on previews, or a separate auth project (your action; see the audit
  above).
- **Production review of the inference function:** written and tested locally, never deployed.
  - its secrets setup;
  - household-scoped caching with expiry;
  - a production budget scope;
  - logging that never stores prompts;
  - an opt-in flow that explains AI and lets each adult turn it off.

  Production AI stays off until you approve it.
- **A feedback path in the app** ("not helpful", "already handled", "wrong person"), so a pilot measures mental load
  directly instead of inferring it.

**What only real families can tell us:**
- **Mental load:** whether a suggestion actually reduces it, or adds one more thing to read. Synthetic rubrics can only
  approximate this.
- **Real calendars:** titles, duplicates, vague events ("Practice?", "Mia thing"), and how often busy time is shared.
- **How families respond to "Could Jess…?":** whether they accept, reassign or ignore, and how fast routines change.
- **The right amount of quiet:** how much silence families want, and which "usual" notes they find reassuring versus
  noise. This decides the ambiguous unfamiliar-event case above.
- **Real costs:** real latency and costs at real volumes, and how often caching actually hits.
- **The meeting:** whether the meeting agenda is used at all, and by whom.

**Suggested pilot shape (once the blockers are fixed):** 5–10 opted-in families, 4 weeks, AI suggestions visible only to
the consenting adults, a daily cap of 1–2 items, and the feedback buttons above. Measure:
- accepted, ignored and "not helpful" per item;
- the weekly question "did the app take something off your mind?";
- cost per household.
