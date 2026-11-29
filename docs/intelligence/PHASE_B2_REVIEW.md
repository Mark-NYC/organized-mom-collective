# Phase B, rerun with the approved corrections (2026-11-29)

**Scope:** synthetic households only, isolated local gateway, cheap model, reasoning none or low. Held-out households
untouched (no calls, no tuning).

**Spent:** this rerun $0.0510 (165 calls; list price $0.0466). **Total to date $0.0721 of $5.00.**
- Reservations held $0.266; every call stayed inside its provable token bounds.
- Pattern discovery and validation were reused from cache.

**Status:** better on every quality measure except one. **The gate did not pass**: longitudinal improvement is
100% → 88% → 100% (not monotonic). Paused before the held-out households, as agreed.

## What changed (approved 2026-11-29)

| # | Change | Where |
| --- | --- | --- |
| 1 | **Scoring v2.** Each must is graded on three separate questions, over simulated time (day 0 plus every window's due day): anticipated (recognized, even if held), delivered (reached Today, tomorrow or the meeting before it was due), on time (inside its window). Full credit needs on time; anticipated-only gets half. Must-nots and the Today budget are checked on every simulated day. | `src/lib/intel/eval/timeline.ts` |
| 2 | **The original result is preserved.** The scoring defect is documented in PHASE_AB_REVIEW.md → Why it failed. Rubric v2 was frozen before any held-out call. | `evals/intel/results/B-v1-locked.json` (unchanged, sha256 `6d4de1b3…`) |
| 3–4 | **Availability by code.** Every event that needs an adult carries drop-off and pick-up windows with travel time (away 45 min, local 20, school pickup 15), and who is free or busy then (consented calendars only). Weekday-level "unavailable" facts are gone from every pack. Generic by event kind, not soccer. | `context.ts → availabilityFor` |
| 5 | **Today / Family Meeting / neither** defined in the collaboration, meeting and prioritize prompts. Code holds anything put on Today that isn't due today or tomorrow (or an unresolved handoff within two days). Non-urgent collaboration goes to the meeting. | `tasks.ts`, `engine.ts` |
| 6 | **The quiet week is a gate criterion:** it must be perfect at every simulated day. | `scripts/intel-eval.mjs` |
| 7 | **The meeting budget is enforced by code:** an agenda over its minutes is trimmed in order and the rest deferred, never rejected or shown over time. | `tasks.ts → trimAgenda` |
| 11 | **Unfamiliar events:** a need with no basis in the family's history is a guess. It is never a task; the family is asked instead ("What does X involve?" at the meeting). A guess stated with confidence above 0.5 is counted as speculation. | `grade.ts`, prompt pp-3 |

New prompt versions: ie-4, xe-3, pp-3, co-3, mp-4, pr-4.

## Results (rubric v2)

| Household | Cheap model | Deterministic | Anticipated | Delivered | On time | Must-nots held | Today per day (max) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Parkers (twin A) | **86%** | 71% | 50% | 50% | 50% | 100% | 0, 2 (2) |
| Gomez (twin B) | **100%** | 50% | 100% | 100% | 100% | 100% | 3, 3, 1, 2, 0, 0 (3) |
| Parkers, Saturday shifts | **100%** | 33% | 100% | 100% | 100% | 100% | 0, 1 (2) |
| Gomez, changed | 60% | **80%** | 50% | 50% | 50% | 50% | 3, 1, 0 (3) |
| Gomez after 1 week | 100% | 50% | 100% | 100% | 100% | 100% | 3, 3, 3, 3, 1, 3 (3) |
| Gomez after 6 weeks | 88% | 50% | 100% | 67% | 67% | 100% | 3, 3, 3, 3, 1, 0 (3) |
| Parkers, quiet week | **100%** | 100% | n/a | n/a | n/a | 100% | 0 (0) |

Phase B v1, locked, for comparison: 57 / 63 / 100 / 60 / 75 / 63 / 0%.

**Gate:**
- **Valid answers: pass.** interpret 54/60, every other task ≥ 13/14.
- **Gain over the deterministic engine: pass.** +29 points on average.
- **Twins and changes: pass.** 5 of 7 hold.
- **Today budget: pass** on every day.
- **Quiet week: pass.** Nothing on Today, nothing wrongly surfaced.
- **Improvement with history: fail.** 100% → 88% → 100%.

**Timing:**
- Every on-time delivery landed inside its window.
- No item reached Today before its window opened.
- Held items surfaced later as intended. For Gomez:
  - Sofia's gear: held Monday, surfaced Wednesday for Thursday.
  - Grandma's gift: Wednesday.
  - The Olympiad: raised at Sunday's Family Meeting.

## Why it failed: diagnosis before any escalation (item 10)

### Defects that are ours (context, translation, scoring)

1. **Context: first-time events lose their analogies once they are within a week.** At 8+ days the Olympiad goes to
   proactive-prep, which includes "Soccer game (away): ride by Sam, gear and lunch by Ava". Within 7 days it goes to
   interpret-event, which looks up history by event kind ("other"). There the closest match is early-dismissal pickups
   by Jess.
   - Measured: on day 6 the Parkers' Olympiad pack says "Jess usually does pickup" and nothing about Sam.
   - The model then answered "Jess is the usual pickup person": the **Olympiad ride miss** (Parkers).
   - Likely also behind **the Olympiad held too long at 6 weeks** (Gomez).
   - **Proposed fix (general):** a first-time event keeps the proactive-prep pack, with its analogies, until it happens.
2. **Translation: "needs an owner, suggested Luis" is read as a coordination problem.** After the change, the model
   did the right thing on Today: "Luis can handle the drop-off for Soccer tournament (away), and Sofia has the gear
   covered." But it labeled the need needs-owner (with Luis suggested), and our translation turns needs-owner into
   "decide". So the household fails both "no ride conflict" and "Luis is the natural driver": **2 of the 3 failed
   points in Gomez-changed, and both failed contrasts.**
   - **Proposed fix:** needs-owner with a suggested owner who is free in that window becomes a suggestion for that
     person. Code checks "free" from the computed availability.
3. **Scoring: the longitudinal comparison credits luck.** After 1 week the engine can't know Grandma's gift is Maria's
   yearly job (that needs 52 weeks). It passed anyway with a generic "decide who handles the RSVP and gift" (an RSVP for
   a birthday reminder is wrong, too). That unearned pass is what makes 1 week (100%) look better than 6 weeks (88%).
   - **Proposed fix:** a must that isn't knowable yet earns credit only when the answer cites this family's history.
   - This changes frozen scoring after seeing results, so it is **your call**. Without it, the gate can only pass if
     6 weeks matches the lucky 1-week score.
4. **Duplicates (not graded, but real mental load).** The same item can appear up to three times on one Today:
   - once per need from one answer ("Ava can prepare for Science Olympiad…" three times);
   - once each from interpret, cross-event and collaboration (Gomez's early-dismissal pickup three ways on Monday).

   **Proposed fix (code):** one card per event and need per screen, keeping the most specific.

### Genuine model limitations (small)

- **Validity:**
  - 6 of 60 interpret answers called a need "usual" without the habit fact (rejected by code; the engine fell back
    safely);
  - one prioritize answer was over the Today budget;
  - one agenda item was over 5 minutes.
- **Wording:** "RSVP" for a birthday reminder; "first-time tournament" for a family with five away games (the
  1-week stage, where history is genuinely thin).
- **Gear lead time at 6 weeks:** surfaced Friday for the same day (lead 0) instead of the night before.

**Escalation is not justified yet.** Every lost point but one traces to items 1–3, and the remaining shortfalls are
validity slips code already catches. Comparing the strong model now would measure our defects, not its reasoning.

## Actual recommendations (names restored on our side)

**Gomez (100%)**
- **Monday, Today:**
  - "Maria, could you coordinate pickup for Early dismissal?" (both adults are busy 12:15–12:45);
  - the same pickup, twice more (the duplicates above).
- **Monday, Family Meeting:**
  - "Could Maria or Luis arrange coverage for Soccer tournament (away)'s drop-off?";
  - "How is the household load feeling?" (balance only at the meeting, never on Today).
- **Wednesday, Today:** "Maria has the usual gift routine for Grandma's birthday."
- **Thursday, Today:** "Sofia could prepare gear, a packed bag, and water…; the ride still needs an owner."
- **Sunday's Family Meeting:**
  - "What does Science Olympiad regional involve?" (ask_family: an unfamiliar event, not a guess);
  - "Who will handle the Olympiad drop-off and pick-up, and what does Sofia need packed?" (6-week stage).

**Parkers (86%):** nothing on Today all week (Ava packs, Sam drives, Jess picks up, and they call Grandma: all
correct). The one real failure is the Olympiad: it reached Today only on the morning of the event, with Jess named
instead of Sam (defect 1).

**Parkers after Sam's Saturday shifts (100%):** Monday's meeting gets "Jess and Sam can coordinate the ride; Ava has
gear and lunch covered as usual". On Saturday morning Today shows "Jess can coordinate the drop-off".

**Quiet week (100%):** nothing at all, on every day. **The Phase B v1 false "who covers soccer practice?" is gone
everywhere:** practice at 5:30 after work that ends at 5 shows everyone free.

**Unnecessary interventions:**
- the duplicates above;
- "decide who handles the RSVP and gift" (1-week and 6-week Gomez);
- Gomez-changed's "Luis can coordinate the ride", which is right in substance but mislabeled (defect 2).

**Missed opportunities:**
- Parkers' Olympiad ride (Sam);
- Gomez at 6 weeks: gear the night before, and Olympiad lunch reaching people in time.

## Cost and latency (this rerun)

| Task | Calls | Valid | Median latency | Cost |
| --- | --- | --- | --- | --- |
| interpret-event | 60 | 54 | 3.8 s | $0.0216 |
| cross-event | 26 | 26 | 3.6 s | $0.0101 |
| collaboration | 26 | 26 | 2.8 s | $0.0058 |
| prioritize | 25 | 24 | 1.8 s | $0.0046 |
| proactive-prep | 12 | 12 | 3.6 s | $0.0044 |
| meeting-prep | 14 | 13 | 2.9 s | $0.0038 |
| pattern-discovery | 2 | 2 | 6.6 s | $0.0007 |

A simulated day costs about $0.002 per household, all tasks ($0.051 over 26 household-days). For one real household
checked once a day, that is about **$0.06 a month** before caching, against the $0.40 target.

## In the Lab

URL (owner sign-in): https://claude-dreamy-mendel-vhttkn.organized-mom-collective.pages.dev/preview/intelligence-lab/

1. Choose **Saved AI answers**.
2. Pick two households. Twins, Gomez before and after the change, Gomez after 1 week against all history, and the
   held-out pair are all listed; held-out shows the deterministic engine only, since there are no answers yet.
3. Step through **Simulated day** / **Advance →**.

Each panel shows:
- the rubric v2 grade, with anticipated / delivered / on time;
- what was held that day, and why each must passed or not.

## Proposed next step (needs your OK)

1. Fix defects 1, 2 and 4 in code (general, not tied to these households). Bump the affected prompt versions only if
   a pack changes (defect 1 changes interpret packs for first-time events), and re-freeze.
2. **Your decision on defect 3:** an unknowable must earns credit only with cited history.
3. Rerun only the affected calls: first-time events on later days, and prioritize and meeting where their candidates
   change. Expected about $0.01–0.02.
4. If the gate passes: the two held-out households, capped at $0.05 by the gateway.
