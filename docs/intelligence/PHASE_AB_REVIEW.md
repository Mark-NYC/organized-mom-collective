# Phases A and B: live results and review (2026-11-29)

**Scope:** synthetic households only, on the isolated local gateway (throwaway Postgres with the $5 rules, ledger in
`evals/intel/ledger.jsonl`). Model `gpt-6-luna` (Standard tier), reasoning effort none or low per task.

**Spent: $0.0211 of $5.00**
- 107 attempts, 65 billed.
- 42 refused before inference, $0: 6 × 401 (proxy not used), 36 × 429 (no credit on the account).

**Status:** Phase A passed. Phase B **did not pass its gate**. Paused here for your review, as agreed, before any
escalation or more households.

---

## Phase A: all eight tasks, one request each (Gomez household)

| Task | Valid | Latency | Cost (conservative) | Reserved max | Tokens in / out (reasoning) |
| --- | --- | --- | --- | --- | --- |
| validate | ✓ | 1.7 s | $0.000016 | $0.000185 | 60 / 16 (0) |
| interpret-event | ✓ | 4.6 s | $0.000350 | $0.001667 | 1,164 / 409 (275) |
| cross-event | ✓ | 5.1 s | $0.000554 | $0.002070 | 1,721 / 676 (516) |
| proactive-prep | ✓ | 5.4 s | $0.000518 | $0.001664 | 1,264 / 720 (406) |
| collaboration | ✓ | 3.1 s | $0.000349 | $0.001610 | 1,119 / 418 (260) |
| meeting-prep | ✓ | 5.4 s | $0.000483 | $0.001872 | 1,198 / 666 (484) |
| pattern-discovery | ✓ | 1.8 s | $0.000172 | $0.001404 | 792 / 145 (0) |
| prioritize | ✓ | 2.3 s | $0.000229 | $0.000805 | 950 / 219 (0) |

Costs are settled conservatively (uncached input at the cache-write rate); list price is about 8% lower. Every call
stayed inside its provable token ceilings; reservations were 4–10× the actual cost.

**Validation failures on the way (all caught by our validators, none shown to anyone):**
1. **Grounding.** The model wrote sentences ("Early dismissal for M3 and M4 on day 2…") and titles where ids belong.
   The schema allowed any string. **Fixed:** every id field is now an enum of the ids in that request.
2. **Meeting too long.** The agenda totaled 16 minutes against a 15-minute meeting; the pack never stated the number.
   **Fixed:** the minute budget is now in the pack and the prompt.
3. **Gate bug.** It passed while one task hadn't been asked. **Fixed:** A requires an answer from every task.

Each fix bumped the affected prompt versions and was re-frozen deliberately; no household, rubric or grading changed.

**Examples (names restored on our side; the model saw M1, E2…):**
- *interpret-event, Early dismissal:* pickup **needs an owner**, basis "Maria and Luis are unavailable" (both work
  Wednesday) plus pickup history; confidence 0.92. Correct.
- *cross-event:* two real conflicts. Nobody is free for Wednesday's 12:30 dismissal, and nobody is free for the start of
  Saturday's tournament (Maria volunteers, Luis works). Correct; the deterministic engine sees neither.
- *proactive-prep, first-ever Science Olympiad:* from this family's own history it suggests:
  - the ride (Maria: she drove all 5 away games, and Luis works Saturdays);
  - lunch (Maria, from the field-trip history);
  - gear, bag and water (Sofia, who can own them);
  - an early start;
  - and asks the family what the event involves.

  Specific and grounded. Gear for a science event is a stretch.
- *pattern-discovery:* "Trash done late co-occurs with Luis working late Thursday": kept by code (p = 0.026 after 150
  comparisons). "Maria asks for a hand co-occurs with dishes done": rejected (lift 1.05).

---

## Phase B: the scenario suite (7 runs, 51 calls, $0.016)

| Task | Calls | Valid | Median latency | Cost |
| --- | --- | --- | --- | --- |
| interpret-event | 17 | 17 | 3.5 s | $0.0058 |
| cross-event | 6 | 6 | 3.7 s | $0.0026 |
| proactive-prep | 5 | 5 | 4.6 s | $0.0019 |
| meeting-prep | 6 | 5 (1 over the minute budget) | 3.0 s | $0.0019 |
| prioritize | 7 | 7 | 2.1 s | $0.0016 |
| collaboration | 6 | 6 | 2.7 s | $0.0013 |
| pattern-discovery | 4 | 4 | 2.7 s | $0.0009 |

**Official grades (frozen rubric):**

| Household | Cheap model | Deterministic | Diagnostic regrade (see below) |
| --- | --- | --- | --- |
| Parkers (twin A) | 57% | 71% | 86% |
| Gomez (twin B) | 63% | 25% | **100%** |
| Parkers, Saturday shifts | 100% | 67% | 100% |
| Gomez, changed | 60% | 60% | 60% |
| Gomez after 1 week → 6 → all | 75% → 63% → 63% | 25% each | **75% → 88% → 100%** |
| Parkers, quiet week | 0% | 100% | 0% |

**Gate:** failed. Only +6 points over the deterministic engine; twin/change contrasts 2 of 7; no longitudinal
improvement; over the Today budget on the quiet week.

### Why it failed

1. **Grading defect (ours).** The rubric graded one Monday snapshot and counted only what reached people that day.
   The model correctly anticipated these, with the right owners, and prioritization correctly *held* them for later in
   the week:
   - Sofia's gear for Saturday;
   - Grandma's gift (Maria, as every year);
   - Olympiad lunch and ride.

   Holding them was right on a Monday, but the grader scored them as "missing". The **diagnostic regrade** credits
   anticipation:
   - musts are checked against everything validated, surfaced or held;
   - must-nots and the Today budget are checked against what reaches people.

   On that regrade, Gomez is 100% and quality rises with history (75% → 88% → 100%). It uses saved answers only and
   cost nothing, but it changes frozen scoring, so it is **not** official until you approve it.
2. **Context defect (ours).** The collaboration task got "Sam is unavailable on weekdays" without hours, so it reasonably
   asked "who can cover soccer practice?" even though practice is at 5:30 and work ends at 5. That one false question:
   - reached Today in every household;
   - broke the quiet week (0%);
   - broke "no early-dismissal problem" for the Parkers.

   **Proposed fix:** availability with hours in every pack that mentions it.
3. **Real model shortfalls:**
   - After the Gomez change, it didn't think of Luis, newly free on Saturdays, as the driver ("make a plan together"
     instead).
   - One meeting agenda still ran over the 15 minutes (rejected).
   - Prioritization put a coordination question on Today too easily.

### What you'll see in the Lab (Saved AI answers)

On the actual V21 Today:
- **Parkers:** "Could Jess and Sam check who can cover Soccer practice, Early dismissal, and Soccer practice?" (the
  false question above). Nothing else; the real items are held for later.
- **Gomez:** "Pickup for Early dismissal needs a plan" (correct, Wednesday); the same false practice question; "Could
  Maria and Luis revisit Pick up Diego…?" (the declined request; the rubric wants it at the meeting, not Today).

On the Family Meeting ("Since last time"):
- **Gomez:** "How will we cover pickup after the early dismissal?"
- **Gomez after 1 week:** "Sofia can take the lead on gear, a packed bag, and water for Soccer tournament (away); the ride
  still needs an owner."

Screenshots: `docs/intelligence/phase-b-lab/` (twins, the Gomez change, history, quiet week). Re-create with `scripts/e2e/intel-lab-e2e.mjs`.

**Lab access:** owner sign-in, confirmed by the database. Tested end to end:
- signed out: sign-in form only;
- helper admin: "Owner only";
- owner: the Lab.

---

## Proposed next steps (each needs your OK; nothing else will be spent until then)

1. **Grading:** adopt the anticipation rule above (musts: surfaced or held; must-nots and the Today budget: surfaced),
   then re-freeze. $0: regrades saved answers.
2. **Context:** give availability with hours to collaboration and prioritize, and add one sentence to collaboration
   ("someone busy until 5 can still cover a 5:30 event; balance and declined requests go to the meeting"). Re-freeze and
   re-run only the affected calls (~$0.01).
3. **Re-run B's gate** on the frozen result. If it passes, Phase C: the two held-out households ($0.05 worst case,
   pausing again for your review), then decide on the remaining classification calls. Strong-model escalation only for a
   task that still falls short after 1–2.
