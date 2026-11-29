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
