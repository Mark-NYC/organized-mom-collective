# Phase B, third run: consolidated recommendations and scoring v3 (2026-11-29)

Part 1 was written and frozen (docs/intelligence/EVAL_FREEZE.json) **before** any inference in this run. Part 2 is
the run's results.

## Part 1: what changed, and the scoring frozen before inference

### Locked earlier results (unchanged)

| File | Scoring | sha256 |
| --- | --- | --- |
| `evals/intel/results/B-v1-locked.json` | v1: one Monday snapshot | `6d4de1b3…` |
| `evals/intel/results/B-v2-locked.json` | v2: anticipation / timing / delivery over simulated time | `32676c71…` |

The code that produced them (grade.ts → `grade`, timeline.ts → `gradeTimeline`) is kept unchanged, so both remain
reproducible.

### Corrections of our own defects (owner-approved, 2026-11-29)

1. **Analogies kept for an event's whole preparation lifecycle.** A first-time event used to lose its analogies when
   it moved from proactive preparation (8+ days out) to interpretation (within the week). Now interpretation gets the
   same analogous history for first-time events (context.ts → `analogousSeries`). "Other" (an unknown kind) is never
   used as a basis when analogies exist.
2. **Availability ≠ suggestion ≠ request ≠ agreement.** Every recommendation carries an owner state:
   - *available*: code computed that someone is free in the window. A fact, never an owner.
   - *suggested*: the engine proposes them, grounded in history; nobody has asked.
   - *requested*: an open request.
   - *confirmed*: an agreement.

   A suggested adult who is busy in that window is dropped. "Needs an owner" is a real gap (decide) only when nobody
   is free; otherwise it's an open job, shown with who is free. Today's card titles are built from this state, not the
   model's sentence: "Luis could handle the ride… (not asked yet)", never "Luis will drive".
3. **One recommendation per need, across all eight tasks** (consolidate.ts):
   - Interpretation, cross-event, collaboration and meeting findings about the same event and need family merge into
     one, with combined evidence. Need families: kit (gear, packed bag, water…), food, transport (ride, pickup, early
     start), gift…
   - The meeting gets only upcoming coordination, nothing that happens before the meeting.
   - Nothing appears on both Today and the agenda.
   - Something already shown on Today is not shown again unless it is due that day.

### Scoring v3 (src/lib/intel/eval/scoring.ts)

| Dimension | What it measures | Notes |
| --- | --- | --- |
| **Usefulness** | The right thing (event, need, kind of action) reached people by its due day. | 1 delivered, 0.5 only anticipated, 0 missed. Owner and evidence don't matter: generic but useful earns it. |
| **Personalization** | For expectations about this family (a named owner, or knowledge only history gives): the right owner AND grounded in this family's facts, history, agreements, decisions or requests. | Not knowable yet = not earned (removes the Phase B v2 luck). |
| **Grounding** | Of everything that reached people, the share whose "Why?" rests on real rows in the pack. | Confident guesses about unfamiliar events are counted separately and fail the gate. |
| **Timing** | Delivered inside the preparation window. | Windows unchanged from v2. |
| **Adaptation** | Across households: twins differ, and changed circumstances flip the right expectations. | Includes a new household whose older routine became obsolete. |
| **Restraint** | Must-nots held on every day; Today budget on every day; **no duplicates** (an explicit failure); no repetition across days; nothing on Today before its window. | |

**New household (obsolete history), `twin-b-routine`:**
- For most of a year Maria drove to every away game (8 games); since Luis stopped working Saturdays, he has driven
  the last 5.
- Both are free this Saturday, and Sofia owns her bag.
- Expected: Luis is suggested for the ride, Maria is not, there is no ride conflict, and no gear suggestion.
- A small week, to keep it cheap.

**Gate (frozen):**
- valid answers ≥ 90%;
- ≥ +20 points over the deterministic engine;
- adaptation ≥ 70%;
- mean usefulness ≥ 80%, personalization ≥ 70%, grounding ≥ 90%, timing ≥ 70%, restraint ≥ 90%;
- no duplicates anywhere;
- no speculation stated as fact;
- the Today budget held on every day;
- the quiet week perfect, with nothing on Today on any day;
- the obsolete routine not followed;
- memory: more memory improves personalization across households, and Gomez with full history scores at least as
  well as Gomez after 1 week. **Not strictly at every checkpoint.**

Thresholds were set before this run, not tuned to it. The scoring changes follow the owner's instructions of
2026-11-29, and none was made to pass the current model.

### The Lab exposes only synthetic data

- **The households are fictional,** bundled into the page at build time from `evals/intel/{worlds,cache}`. The Lab
  reads nothing from a database.
- **Owner sign-in is the admin sign-in.** The only database call is `admin_whoami` (who is signed in, and their role).
  Tested: the gate calls nothing else.
- **The browser blocks everything else** (`public/_headers`, preview Lab paths): `connect-src` allows only
  `…supabase.co/auth/v1/` (sign-in) and `…/rest/v1/rpc/admin_whoami`. Even with the owner's session, the page cannot
  reach any table or other function, so it cannot read or change real household records.
  - The Lab bundle does contain the app's account module, through a shared model import, though nothing in the Lab
    calls it. The policy blocks it anyway.
- **The preview runs on its own origin** (`*.pages.dev`), so nothing in the browser is shared with the production site.
- **Production builds don't contain the Lab** (astro.config.mjs → labEnabled).

---

## Part 2: results (run after the freeze above)

**Spent this run:** $0.0161 (54 calls; list price $0.0147), inside the $0.02 hard cap. **Total to date $0.0882 of
$5.00.** Every call stayed inside its provable bounds.

**Gate: did not pass.** Held-out households not run (no calls, no tuning). Paused for your review.

| Household | Overall | Deterministic | Useful | Personalized | Grounded | On time | Restraint |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Parkers (twin A) | 70% | 40% | 50% | 50% | 100% | 50% | 100% |
| Gomez (twin B) | **97%** | 21% | 100% | 100% | 100% | 83% | 100% |
| Parkers, Saturday shifts | 60% | 28% | 100% | **0%** | 100% | 0% | 100% |
| Gomez, changed | **90%** (v2: 60%) | 38% | 100% | 100% | 100% | 50% | 100% |
| Gomez after 1 week | 79% | 21% | 100% | 60% | 68% | 67% | 100% |
| Gomez after 6 weeks | 75% | 21% | 92% | 80% | 75% | 50% | 80% (2 duplicates) |
| Quiet week | **100%** | 100% | n/a | n/a | 100% | n/a | 100% (nothing, every day) |
| Older routine obsolete | **40%** | 36% | 0% | 0% | 100% | 0% | 100% |

Across households:
- usefulness 80%;
- personalization 56% (needs 70%);
- grounding 93%;
- timing 50% (needs 70%);
- restraint 98%;
- adaptation 7 of 9 pairs;
- valid answers: interpret 58/62, all other tasks 100%;
- speculation 0.

**Memory:** Gomez's personalization rises with memory: 60% → 80% → 100% (1 week → 6 weeks → full). The across-household
check failed: "thin" 60% vs "rich" 55%.

**What improved:**
- **Duplicates:** from up to three copies of one item on a single Today (v2) to 2 in the whole run.
- **Gomez-changed:** 60% → 90%. Today now says "A ride for Soccer tournament (away): Luis is free then" (availability,
  not agreement) instead of a false coordination problem.
- **Quiet week:** still perfect.

### Why the gate failed: our defects vs. the model's

| Gate failure | Cause | Whose |
| --- | --- | --- |
| Obsolete routine (40%) | The model got it right: "ride: usual, basis H1" (Luis, last 5 games). Our validator rejects "usual" without a usually-owner fact, and our facts need 75% of the last 8: Luis has 5 of 8, so no fact. The **whole answer** was rejected, so nothing reached anyone. The model also left the owner blank. | **Ours** (habit facts ignore recency; one bad need rejects the whole answer). Model: owner left blank. |
| 2 duplicates (Gomez, 6 weeks, Wednesday) | "Tomorrow" items are not checked against the meeting agenda: "Sofia: gear… ride" (tomorrow) and the agenda's "How can we arrange drop-off for Sofia's tournament?" | **Ours** (engine) |
| Personalization 56% | Parkers, Saturday shifts: the rubric wants Jess *suggested* for the ride. The model followed our prompt ("suggest an owner only when history supports it"; Jess never drove), and code showed "Jess is free then". The rubric contradicts the owner-state rule you just set. | **Ours** (rubric vs policy). **Your call** |
| | Older routine: above. | Ours |
| | Gomez 1 and 6 weeks: Grandma's gift isn't knowable yet. | Expected (no credit by design) |
| | Parkers' Olympiad: the ride was **omitted**, although the pack now says "Sam usually drives to away games" (F1). | **Model** |
| Timing 50% | Checkpoints are only day 0 and each due day. A ride the model gives lead 0 can only surface on the event morning (Gomez-changed, Parkers Saturday shifts). A daily engine would show it the day before. | **Ours** (measurement design, chosen to save cost) |
| | Gomez at 6 weeks: gear held past Friday. | Mixed (prioritize) |
| Memory across households | Only Gomez has memory stages, so "thin vs rich" compares different families (the rich group includes the obsolete-routine household at 0%). Within Gomez, personalization rises 60 → 80 → 100%. | **Ours** (gate design) |

**Genuine model limitations, after removing ours:**
1. The Parkers' Olympiad ride omitted despite the grounding fact.
2. "Usual" without naming who.
3. Generic gift suggestions with thin history ("A small gift could help…"): ungrounded, correctly penalized under
   grounding.
4. Lead 0 for rides.

The first is the one candidate for a strong-model comparison on the same inputs, after our defects are fixed (item 10).

### Proposed corrections (need your OK; nothing more spent until then)

1. **Habit facts respect recency:** an owner who did the last N consecutive times (N ≥ 4) is the current habit, even if
   older history disagrees.
2. **Validation per need:** an invalid need is dropped, not the whole answer.
3. **Engine:** check tomorrow items against the agenda too.
4. **Measurement:** add a checkpoint the day before each due day; daily engine behavior is what a family sees.
   Increases calls by about 40%.
5. **Memory gate:** give the Parkers matched 1-week and 6-week stages, so memory is compared within families across
   two households, not between different families.
6. **Your decision:** when exactly one adult is free and no history names anyone, is "Jess is free then" (available)
   the right outcome, or should the engine suggest her?

   My recommendation: available is right; it is your owner-state rule. That would change the Parkers' Saturday-shift
   expectation to accept it.

Estimated rerun: about $0.02–0.03 (affected calls, plus the new checkpoints and Parkers stages). Then the held-out pair
under the $0.05 cap.

### Before broader claims: a genuinely unseen set (item 9)

The held-out pair's descriptions were seen during development, so passing on them shows little about generalization.
Proposal:
- Generate 10 households procedurally from a seed I don't see: varied family shapes, schedules, history lengths,
  changed and obsolete routines, unfamiliar events, quiet weeks.
- Derive the expectations mechanically from the generator's ground truth, not hand-written after seeing the families.
- Seal them (hash in the freeze manifest) until one evaluation.

About $0.10 for 10 households.

## The Lab

**URL (owner sign-in):** https://claude-dreamy-mendel-vhttkn.organized-mom-collective.pages.dev/preview/intelligence-lab/

Choose **Saved AI answers**, pick two households, and step through **Simulated day** / **Advance →**. The panels show
the six dimensions, duplicates, repeats, what was held each day, and why each expectation passed.

**Verified end to end** (`scripts/e2e/intel-lab-e2e.mjs`, run with the page's real CSP):
- signed out: sign-in form only;
- helper admin: "Owner only";
- owner: the Lab.

The owner's page made exactly two backend requests: `POST /auth/v1/token` and `POST /rest/v1/rpc/admin_whoami`. A
household table read from the Lab page is blocked by the browser.

Screenshots: `docs/intelligence/phase-b3-lab/`.
