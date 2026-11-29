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
