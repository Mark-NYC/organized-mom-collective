# Household Intelligence Engine: architecture

**Goal:** an app that increasingly understands how a particular family operates, and helps them anticipate, prepare
and collaborate. Not a calendar classifier.

**Status (2026-11-28):**
- Built and tested on synthetic households, and visible in the private Household Intelligence Lab.
- No live model calls yet.
- Production unchanged: V21 renders exactly as before without an engine view.

Evaluation plan and budget: [EVALUATION_PLAN.md](EVALUATION_PLAN.md).

---

## 1. Layers

```
household data (V21 state: events, agreements, decisions, requests, meeting)
  + accumulated knowledge (preparation history, development decisions, Stage B memory, feedback)
        │
        ▼
facts (src/lib/intel/world.ts)            deterministic, evidence-counted: who usually does what, what was
        │                                  missed, what's done early, who is busy when, what a child can own…
        ▼
context packs (src/lib/intel/context.ts)  per task: the minimal RELEVANT slice, pseudonymized, ids on every row
        │
        ▼
eight AI tasks (one gateway)              supabase/functions/_shared/intel/tasks.ts + handlers/intel-infer.ts
        │                                  closed schemas, grounding, semantic checks in code, budget, cache
        ▼
validation + pattern re-testing           every answer re-checked; every discovered pattern re-tested on the data
        │
        ▼
prioritization and restraint              what reaches Today, the meeting, later, or nobody
        │
        ▼
engine view (src/lib/intel/view.ts)       → the real V21 Today ("What matters": suggestions with "Why?")
                                          → the real Family Meeting ("Since last time": agenda)
```

**The deterministic V21 engine stays underneath.**
- Requests, conflicts, each-time decisions, changes and the plan work as they do today.
- The intelligence layer only adds grounded suggestions and agenda items.
- If an answer is missing or invalid, it contributes nothing.

---

## 2. The eight tasks

Each task has its own input pack, output schema, validation rules, cache policy and evaluation criteria.

| # | Task | Input (pack) | Output (closed) | Code checks (beyond the schema) | Cache | Evaluated by |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **classify-event** | ≤20 titles (people as tokens), repeats, part of day | kind, generic needs, confidence | ids from input, each once | **generic** (shared by all households) when titles are token-free; else household; 365 days | accuracy vs labels, beside the rules (`src/lib/intel/eval/evaluate.ts`) |
| 2 | **interpret-event** | one event + this family's agreements, decisions, facts and prep history for its series/kind/attendees, who's busy that day | per need: covered (by agreement), usual (by habit), needs-owner, suggest, not-needed; owner, basis, lead time | covered names the covering agreement; a covered need is never re-suggested; "usual" needs a usually-owner fact; a child only for needs they can own; every judgment cites basis ids | household, 7 days | rubric must/must-not, owner, lead time |
| 3 | **cross-event** | the coming week's events, agreements with times, adults' busy time (private calendars as "busy" only), relevant facts | interactions: conflict, tight transition, stacked prep, agreement at risk, routine disrupted, covered | ≥2 involved ids; a "conflict" must be a real overlap for a shared person, or an event that needs an adult while every adult is busy | household, 1 day | rubric (coordination expectations), false alarms |
| 4 | **proactive-prep** | a first-time event + this family's analogous history (one per earlier series, who did each need, outcomes) | needs with why (analogy / event type / fact), owner, lead time; ask_family when unsure | basis from analogies/facts; child-own rule | household, 3 days | rubric (first-time event expectations) |
| 5 | **collaboration** | requests (open/declined), each-time decisions (how often decided late), owner-differs, load, availability | unresolved, disrupted, shared decision, rebalance question, make-it-usual | balance questions only at the meeting; no blame or assignment words | household, 1 day | rubric (meeting expectations, no balance on Today) |
| 6 | **meeting-prep** | the week, code-validated candidates (from 3, 5, the deterministic carry-forward, supported patterns), preferred length | ≤5 agenda items: kind, question, minutes | from candidates or cites evidence; minutes within the family's length (10 or 15) | household, 7 days | agenda covers what matters, within time |
| 7 | **pattern-discovery** | week-by-week series of what happened (late parts, events, requests) | ≤5 hypotheses: subject, relation, object | **every hypothesis re-tested by code:** ≥3 supporting weeks, lift ≥1.5, one-sided Fisher exact p ≤0.05; only supported ones become candidates | household, 30 days | real pattern kept, coincidence rejected |
| 8 | **prioritize** | all candidates with urgency, importance, confidence, days until, feedback, whose concern, assistance setting, budget | per candidate: today / tomorrow / meeting / hold / drop, reason | every candidate decided; never/not-relevant feedback → drop; within the Today and meeting budgets | household, 1 day | restraint (Today budget), quiet weeks stay quiet |

**Shared output rules:**
- Free text is one short phrase that refers to people and events only by tokens from the input.
- Phrases are rejected for blame or assignment language ("forgot", "should have", "must", "assign"…).
- A **"usual"** status lets a model stay quiet with a grounded reason: the family's own habit covers this.

---

## 3. Minimal, not starved

Minimization removes identity, not meaning.

| Kept (reasoning needs it) | Removed (identity, not needed) |
| --- | --- |
| Who attends (tokens), adult or child | Names (tokens instead; mapped back only on our side) |
| What a child can own (from the family's own development decisions) | Ages, birthdays, birth years |
| This family's agreements, decisions, feedback | Descriptions, notes, places, contact details |
| How they prepared before (counts: on time, late, missed; by whom) | Dates (days from today instead) |
| Who usually does what; who is busy when | Private calendar titles ("Busy" only) |
| Analogous earlier events (one per series) | Household ids |

**Relevance:**
- Each pack selects by subject (this event, its series, its kind, its attendees, that weekday or day).
- Lists are capped (facts 12, history 8, analogies 6, events 25…).
- Measured pack sizes: interpret-event averages 1.3k characters, cross-event 2.9k.

**Bugs found and fixed while building this:**
- A one-off volunteer shift became "unavailable every Saturday". It is now only about that day.
- A first-time event drew unrelated "analogies". Analogies now come by kind and event family, one per series.
- Private work calendars appeared as family events in Our week. They are now busy time only.

---

## 4. Caching

- **Key:** a fingerprint of (task, prompt version, exact model, exact context pack, and the household for personalized
  tasks). Any change in memories, agreements, events, preferences or feedback changes the pack, so a stale personalized
  answer is never found. Prompt and model upgrades change the key too.
- **Generic** (classification only, token-free titles): one answer for every household, kept a year. Only the
  classification is shared, never anything personal.
- **Household** (everything personalized):
  - keyed to one household; another household can't even compute the key;
  - expires after 1–30 days by task;
  - in production, stored per household (`intel_interpretations`); in evaluation, `intel_inference_cache` with
    `scope`, `household_key` and `expires_at`, enforced in the database.

---

## 5. Explanations ("Why?")

An answer cites ids. `src/lib/intel/explain.ts` turns those citations into the family's own facts, with names, on our
side only. For example: "Maria usually takes care of the ride for away games (5 times)", "Gear was missed 2 times
recently for away games", "Luis works Saturdays". Nothing is invented: every line is a row the code put in the pack.

---

## 6. Where it shows

- **Today:** a "suggestion" in What matters, with "Why?" and "Got it". Prioritization keeps it within the Today budget
  (3, or 1 with "fewer").
- **Family Meeting:** agenda items in "Since last time", with "Why?" and "Talked about it".
- **The household intelligence Lab** (`/preview/intelligence-lab`): the same real components, side by side, for any
  synthetic household and answer source.

These hooks are opt-in: production has no engine view, so V21 is unchanged. Tests:
`tests/intel-reasoning.test.ts`, and the existing V21 suites (622 tests) pass.

---

## 7. Production path (later, each step needs approval)

1. Apply the reviewed migrations. AI is off for everyone; learning signals start.
2. Build each household's world on the server from its data and the engine memory, run the deterministic parts, and
   show nothing new until the owner approves.
3. Shadow mode on internal test households: answers recorded and compared, never shown.
4. Families who said yes to AI help: suggestions and agenda in the real screens.

**Cost aim: about $0.02–0.03 per active household per month** on the cheap model (cap $0.40):

| Job | Volume | Estimate |
| --- | --- | --- |
| Interpret new or changed events | ~17/month | ≈ $0.005 |
| Cross-event and prioritize | on change, at most daily | ≈ $0.012 |
| Collaboration | on change | ≈ $0.005 |
| Proactive prep, meeting, patterns | | ≈ $0.003 |

These are worst-case per-request estimates. Real token counts from evaluation replace them.
