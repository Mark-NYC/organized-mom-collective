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
