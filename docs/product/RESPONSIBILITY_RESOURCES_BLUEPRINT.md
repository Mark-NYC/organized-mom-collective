# Personalized responsibility resources: audit and blueprint

**Status (round 5, 2026-11-30): first release complete and prepared as seven release candidates for individual review
(§42, §52).** Part IV (§41–§52) is current; Part III (§26–§40, round 4), Part II (§14–§25, round 3) and Part I (§0–§13,
rounds 1–2) are kept for the record. Where parts disagree, **the later part wins**. Experimental branch
`claude/elegant-thompson-hksiay`; the lab (`/app/club/lab/ready-for-tomorrow`) and the public builder
(`/family-habit-builder`, noindex) are unlinked prototypes. Nothing deployed, migrated, billed or entitled; no live
monthly resource replaced; the parallel intelligence branch is unchanged. The print CSS fixes (§36, §41) change how
existing printables render in the app.

**Round 5 deliverables:** completed inventory and printed review: §41 · release readiness: §42 · development
intelligence interface: §43 · developmental validation: §44 · shared state and the revised persistence proposal: §45 ·
coordination items: §46 · conflicts: §47 · integration sequence: §48 · verification: §49 · limitations: §50 · blockers:
§51 · release-candidate manifest: §52.

**Guiding principle:** the app helps parents teach; the physical resources help children succeed; the intelligence
engine knows when to step back. Success is more family ownership with less parental management, not more engagement,
printables, notifications or responsibilities.

**Round 4 deliverables:** (1) prototype: lab views 8–11 and §34 · (2) Room Reset: §31 · (3) After-Dinner Kitchen Team:
§32 · (4) public Habit Builder: §35 · (5) resource metadata: §27 · (6) adaptive rules and tests: §28–§29 · (7) eight-week
simulation: §34 · (8) curriculum mapping: §33 · (9) this blueprint · (10) gaps and decisions: §38–§40.

**Round 3 deliverables, where to find them:** (1) blueprint update: Part II · (2) inventory of formats, monthly
resources and Responsibility Cards with their skills: §18a, §21, §22 (and §1) · (3) assets mapped to the toolkit: §18a ·
(4) consolidated components: §18 · (5) support-selection logic: §17 (`support.ts`) · (6) twelve-month audit: §21 ·
(7) interactive format comparison: prototype view **7 · The toolkit** · (8) Ready for Tomorrow reevaluated: §16 and view
**6 · Right-sized supports** · (9) gaps and next three resources: §24 · decisions: §25.

**Governing documents (unchanged, and this proposal is subordinate to them):**
[RESPONSIBILITY_DEVELOPMENT_FRAMEWORK.md](RESPONSIBILITY_DEVELOPMENT_FRAMEWORK.md) (MAWL × habit × context × family
choice), [RESOURCE_ALIGNMENT.md](RESOURCE_ALIGNMENT.md) (one pathway, one skill id),
[FAMILY_DEVELOPMENT_ENGINE.md](FAMILY_DEVELOPMENT_ENGINE.md) (skills library, development records, weekly meeting),
[UNIFIED_FAMILY_ARCHITECTURE.md §13](UNIFIED_FAMILY_ARCHITECTURE.md) (the twelve monthly pages are the source of
truth), [docs/club/PLAN_ARCHITECTURE.md](../club/PLAN_ARCHITECTURE.md) (the shared Club plan shell),
[docs/club/PERSONALIZATION_FOUNDATION.md](../club/PERSONALIZATION_FOUNDATION.md), [AGENTS.md](../../AGENTS.md).

**The one-sentence answer.** Most of what this initiative needs already exists in four separate places that don't
yet know about each other: a **skill library** (`src/lib/family-development/skills.ts`), a **family decision
record** (`household_development`), a **shared plan shell** for personalized printables
(`src/components/club/plan/`), and **twelve month-specific printables** whose engines each re-implement the same
basics. The missing piece is a thin **resource layer** between the skill and the printable: a typed resource
definition, four reusable print formats extracted from March, September, October (and August/February), one
generic preparer on the personalization foundation, and one delivery-agnostic host page. That is the blueprint
below.

---

# Part I — Audit and reference prototype (rounds 1–2)

## 0. Methodology check: the five transfers are already in the doctrine

The brief asks every resource to transfer some combination of **remembering, initiating, knowing what to do,
completing, and recognizing when it's finished**. This is not a new framework. It is the framework's own definition
of Launch ("the child can **notice, initiate, prepare, do, check**, and recover when things change") and of the
habit model ("a reliable existing cue, a small action, and a natural satisfying finish"). The mapping used
throughout this document:

| Transfer (brief) | Existing doctrine term | Existing printed mark that carries it | Existing engine signal |
| --- | --- | --- | --- |
| Remembering | Notice; habit cue | `habitCue()` WHEN line (`personalize/marks.ts`); March "CUE"; September "AFTER THIS" | *consistency* ("happens at the cue without reminders") |
| Initiating | Initiate | October back "Help them begin, not the whole job"; September "Keep the reminder" placement | *consistency* |
| Knowing what to do | Prepare/do (Model, Assist) | Step pictures: February, August, October front | *performance* ("can do the steps") |
| Completing | Do | The job rows themselves | *performance* |
| Recognizing finished | Check; finish line | `doneLine()` DONE WHEN; March "FINISHED WHEN"; October "How do we know it's finished?"; February "Your finish line" | *performance* / *ownership* |
| (Recover when things change) | Watch variations | October back "If they resist / If they get distracted" | `variations_practiced` |

**Proposal:** each resource declares which of these transfers it carries (`transfers` in §5). It is an annotation
for authoring and QA, never shown as a score, and it never replaces MAWL as the progression. MAWL stays the
progression; the transfers say which part of the job the paper takes off the parent.

The doctrine's stage names are also already settled in parents' words (`src/lib/family-development/language.ts`)
and, since the two-tab redesign, **stages are invisible in the app**: parents see what to do next, never a stage
label. Resources follow that rule.

---

## 1. Inventory of existing resources and printable formats

### 1a. Family Meeting Club monthly resources (the twelve pages; `src/data/club/month-pages.ts` is canonical)

| Month | Page / printed name | Printable component · engine | Sheets | Format family | Responsibility it transfers |
| --- | --- | --- | --- | --- | --- |
| Jan | `/app/club/january` · Our Family Focus | `MeetingGuidePrintable` · `meeting-guide/generate.ts` + `habits/recommend.ts` | 1 | Meeting companion with per-child habit ideas | Choosing one shared focus; per child: one habit (cue, action, ownership, support) |
| Feb | `/app/club/february` · My Clothes, My Job / I Can Do My Own Laundry | `FebruaryLaundryGuides` · `february-laundry.ts` | 1 per readiness level in use | **Skill guide** (illustrated steps, finish line, laundry days, machine operator) | Laundry steps by readiness |
| Mar | `/app/club/march` · Our Family Rhythm (+ Spring Prep tab) | `MarchFamilyRhythm` · `family-rhythm.ts` | 1 | **Ownership chart** (shared moments, rows in member colors, finish line, "New habit") | Everyone's part of a shared moment |
| Apr | `/app/club/april` · Our Dinner Team | `AprilDinnerPlan` · `april-dinner-plan.ts` | 2 (front/back) | Role chart + one prepared dinner | Dinner roles |
| May | `/app/club/may` · Our Summer Day | `MaySummerRhythm` · `may-summer-rhythm.ts` | 1 | Day rhythm (anchors, WHEN, owners) | Following a day without asking |
| Jun | `/app/club/june` · Snack Station | `JuneSnackStation` · `june-snack-station.ts` | 1 | Station sign by level | Making an approved snack |
| Jul | `/app/club/july` · I'm Bored! What Can I Do? | `JulyActivityBoard` · `july-activity-board.ts` | 1 | Choice board | Starting play independently |
| Aug | `/app/club/august` · Back to School Without the Scramble | `AugustSchoolRoutines` · `august-school-routines.ts`, `august-routine-chart.ts` | 3 (plan, morning, after school) | **Visual routine** (numbered rows, icon, step, WHEN/time, completion banner) | Morning and after-school sequences |
| Sep | `/app/club/september` · Our Family Habit Cards | `JanuaryHabitCards` (legacy name) · `january-habit-cards.ts` | 1 (2 cut-out cards + "Start with one habit") | **Habit card** | One cue → one action, placed where it happens |
| Oct | `/app/club/october` · Our Daily Reset | `OctoberDailyReset` · `daily-reset.ts` | 2 (child front / parent back) | **Front-and-back** (child visual tool + parent coaching guide) | Tidying at a cue, to a visible finish |
| Nov | `/app/club/november` · Our Family Ownership Plan | `NovemberOwnershipPrintable` (resource route) | — | Whole-job ownership plan | Adults and kids owning whole jobs |
| Dec | `/app/club/december` · Your Christmas Mission | `DecemberMissionPrototype` · `december-christmas-mission.ts` | 2 | Mission + cards | Kids leading a kindness mission |

Not monthly, same shell: **Welcome Family Rhythm** `/app/club/family-rhythm` (March's engine and sheet,
`context="welcome"`, no deadline, approval stored in `club_welcome_plans`). Unlinked/in review:
`/app/club/march/spring-clean`, `/app/club/family-chore-chart-prototype`.

### 1b. Older Club surfaces (still routed; not the member's primary path)

- `/club/resources/<slug>`: forwards to the app page for every month except November and January 2027 (saved
  member work, [§13c](UNIFIED_FAMILY_ARCHITECTURE.md)).
- `/club/kits/<slug>` (mailer QR target, forwards members), `/club/<month>-preview` sample pages,
  `/club/worksheet-generator`.
- `/club/tools/*`: eleven Club-wrapped versions of site tools (routine-chart, chore-chart, habit-builder,
  connection-planner, meal-team, packing, school-wrap-up, screen-time, spring-cleaning, family-reset,
  traditions-picker), configured in `src/data/club/tools.ts`.
- The **kit registry** (`src/data/club/kits/*.ts`, `KitConfig` in `src/data/club/types.ts`) with its own item model
  (`KitItem`: `doneMeans`, `levels` learning/with-check/owns, `requires`) and React print components
  (`src/components/club/print/`: `Worksheet`, `ResponsibilityChart`, `SchoolPrintables`, `LetterPrintables`). It
  feeds mailer letters and older editors; members don't open its printables today.

### 1c. Free public resources that touch responsibility

| Resource | Source | Format |
| --- | --- | --- |
| Chore Chart by Age `/chore-chart` | `src/components/site/ChoreChart.astro`, `src/data/chore-recommendations.ts` (30 `choreChoices` with ids, min ages, safety notes), legacy `OriginalChoreChart.astro` + `src/data/chore-chart.ts` (with rewards) | Chart |
| Routine Charts `/routine-chart` | `src/data/routines.ts`, `src/data/responsibilities.ts` (16 illustrated jobs from the physical cards) | Visual routine |
| Family Responsibility Chart Builder `/family-responsibility-builder`, `/family-chore-chart` | family responsibility tools | Ownership chart |
| 10-Minute Family Meeting Agenda `/family-meeting-agenda` | — | Meeting sheet |
| Lunch & Snack Station, Laundry System, Screen Time Contract, Command Center Setup, Mental Load Worksheet | `src/data/free-tools.ts` (26 tools) | Various |
| Age guides `/guides/chores-for-{4-5,6-7,8-9,10-12}-year-olds`, `/guides/kids-chores-without-reminders`, routine and room-reset guides (19 guides) | `src/data/guides/guide-directory.ts`, `scripts/lib/kids-chores-mini-guides.mjs`, `scripts/lib/age-chore-card-config.mjs` | PDF guides with card-style previews |
| Kids' Responsibility Cards (physical, **not on sale**) | `src/data/responsibility-cards.ts` (`pageUrl: null`) | Illustrated card + three how-to steps. **Rule in code: the cards' steps and card layouts never go on the website.** |

### 1d. Illustrations available for reuse

- `public/images/club/icon-library/` (69 published Club library icons: backpack, water-bottle, lunch-box,
  doing-homework, putting-on-shoes, place-setting, table-after-meal, washing-dishes, sorting-clothes,
  stack-of-clothes, spray-bottle-and-cloth, toothbrush, pajamas, clear-floor, toys-in-toy-basket, …).
- `public/images/club/routine-icons/` (14 icons cleaned for print by `scripts/prepare-routine-chart-icons.py`).
- `public/images/club/shared-icons/`, `public/images/club/september/`, `public/images/club/october/`,
  `assets/icons/ofc/` (february, march, updatedicons SVG masters incl. `calendar.svg`, `school-folder.svg`,
  `check-look.svg`, `clock.svg`), `public/images/responsibilities/` (16 card illustrations).
- Catalog: [docs/icon-asset-catalog.md](../icon-asset-catalog.md) (499 files; 143 stems in several formats; it is a
  file inventory, not a style audit).

---

## 2. Comparison of the monthly kit implementations

### 2a. The reference trio

Rendered with the Rivera sample (Ana, Luis, Sofia 10, Mateo 7, Elena):

| | **September · Habit Cards** | **March · Our Family Rhythm** | **October · Daily Reset** |
| --- | --- | --- | --- |
| Layout | Header + two quarter-sheet cut-out cards (dotted cut lines, scissors) + "Start with one habit" (Show it · Put it in sight · Practice it) | Centered: family name, legend of members in their colors, 2–3 moments each with CUE, rows (owner color bar, name, March icon, job), FINISHED WHEN, "This week, we're practicing", motto | **Front (child):** title, "When do we start?" cue panel, 2–3 picture jobs with person responsible, start tip, "How do we know it's finished?" · **Back (parent):** Remind → Help start → Let them finish ladder, If they resist / get distracted, Fewer reminders over time, note from Megan |
| Personalization actually used | **Names only.** Fixed four defaults (`HABIT_DEFAULTS`); children's first names applied to card titles; a six-problem "habit finder" | **Full foundation.** Priority, challenges, existing and wished-for responsibilities, ages, member colors; 300 generated households tested | Ages (youngest child sets job count), owner per job; no profile answers |
| Personalization engine | Own (`applyFamilyNames`) | `familyContext`, `family-rhythm.ts` (845 lines) | Own (`ageOf` defaults to **8** when no birth year) |
| Shared marks | Own cue styling | `ownerTag`; own CUE and FINISHED WHEN | Own |
| Parent coaching on paper | Three short lines | One line ("Practice together at first. Then let them take the lead.") | A full back page |
| What prints, fingerprinted | Active cards | Plan + profile snapshot | Both sides |
| Editor pattern | Desktop dialogs ("Edit card wording", finder), contenteditable on sheet | Three-level editor (`march-rhythm-editor.ts`), phone sheets | Dialog + contenteditable on sheet |
| No-tracking rule | Holds | Holds (tested) | Holds |
| Typography on paper | Georgia + hard-coded Montserrat | Georgia + `--font-sans` | Georgia + hard-coded Montserrat |

### 2b. What every month shares (already reused, do not rebuild)

All twelve app pages use `ClubPlanShell` → family gate, `ClubFamilyMeeting` (Monthly Tool / Family Meeting switch,
except January and November which *are* the meeting), `ClubPlanScreen` (<1100px) and `ClubPlanDesktop` (≥1100px
rail), `ClubPrintableProof`, `ClubPrintStyles` (`data-plan-sheet` pages only, Letter, WebKit padding), the
`PlanResource<S>` contract (`ready/state/update/replace/setPersist/fingerprint`), `planKey`/`readScoped` tab
storage, the account bridge (`club_resource_versions`), approval-by-fingerprint (`plan/status.ts`), copy mode
("print a copy", `setPersist(false)`), and `clubEditingDeadline(kit.month)`.

### 2c. What each month re-implements (duplication)

| Concern | Implementations found |
| --- | --- |
| Member type + age-in-month | `PlanMember` (sunday-reset), `ResetMember` (daily-reset), `JuneMember`, `JulyMember`, April's, February's, plus the foundation's `familyContext`. **Fallback age when no birth year differs:** October 8, foundation 6, July clamps 2–18. |
| "Jobs/habits" content | `HABIT_DEFAULTS` + `FINDER_SUGGESTIONS` (September), `habit-library.ts` (January), `skills.ts` (43 skills), `KitItem` libraries (`libraries/ownership-jobs.ts`, `school-year.ts`), `family-rhythm.ts` moment job libraries, `daily-reset.ts` `JOB_OPTIONS`, `family-meeting.ts` `MeetingExample`s, `chore-recommendations.ts`. **Seven sources, one crosswalk** (`CHORE_CHOICE_TO_SKILL`, illustration ids). |
| Cue vocabulary | Shared `personalize/cues.ts`, but September (`anchor`), October (`TRIGGERS`), habit library (`anchors`) and skills (`cueSuggestions`) each keep their own lists. |
| Finish line | `doneLine()` shared mark; March `finishLine()`, October "How do we know", September none on the card, skills `finishLine`, `KitItem.doneMeans`, `MeetingExample.finished`. |
| Progress vocabulary | `KitItem.levels` learning / with-check / owns · `ProgressStatus` practicing / improving / independent / struggling / retired (`family-plan.ts`, `FollowThrough.tsx`, migration 20261204) · development `stage` model/assist/watch/launch + `status` active/paused/launched/dismissed + check-in strong/partial/not-yet (migration 20261207). **Three vocabularies for one idea.** |
| Printable font | `--font-sans` resolves to **Figtree** inside the app (`src/styles/v17.css`) and **Montserrat** elsewhere (`global.css`); September and October hard-code Montserrat, January/February/March inherit. The same printable can print in different typefaces depending on the host page. |

### 2d. Findings worth acting on (not changed here)

1. **September is the least personalized resource** despite a full habit library and selector
   (`habits/recommend.ts`) already powering January. It prints fixed defaults with children's names on them: the Rivera sample prints "Mateo's backpack", but the card's owner
   stays the family default (it prints "My daily reminder"), so the name is a label, not a preparation.
2. **The skill library's coaching copy is mechanically templated** (e.g. `assist: "Do make my bed together
   together…"`; 40 of 43 `launch` lines are the same sentence). Fine for internal ranking, **not yet print quality**. Any resource
   that prints from it needs an editorial pass first.
3. **The development engine doesn't point to any resource.** A meeting can agree "Mateo packs his bag" but nothing
   offers the printable that teaches it.
4. **Every plan page is bound to a kit month's deadline** (`clubEditingDeadline(kit.month)`). Only the Welcome
   resource escapes it (`context="welcome"`). On-demand resources need the same escape.
5. **Approval is still a tab-only prototype** for monthly pages (sessionStorage), except Welcome (server).
6. **October's back page** says "reduce how much Mom has to direct" and starts with "Remind them of their job",
   which sits awkwardly with the meeting-copy rule (no "Mom") and "don't make Mom the reminder". Frozen month; noted
   for the future format, not to be edited here.
7. **Print page count.** In a headless Chromium Letter PDF of the dev build (`preferCSSPageSize`), September and
   March produced 2 pages for 1 sheet and October 3 for 2: the sheet footer spilled. Could be a dev-build artifact
   (the dev toolbar was present); **verify on a production build in Safari and Chrome** before treating it as a bug.
   Edit affordances (pencils, buttons) were correctly absent in print on all three.
8. **Docs drift:** PLAN_ARCHITECTURE.md's opening still lists January as Habit Cards and some storage keys; the
   pages are the source of truth (§13). Worth a cleanup pass.
9. **Production state of migration 20261207** (development records) is recorded in repo docs as *not applied*
   (FAMILY_DEVELOPMENT_ENGINE.md, APP_STORE_LAUNCH.md), while V20_LAUNCH.md lists the development layer in Let's
   Practice. Confirm in production (read-only) before planning on it; this audit did not touch production.

---

## 3. Map of reusable components and personalization functions

| Need in a responsibility resource | Reuse as-is | Reuse after extraction | Missing |
| --- | --- | --- | --- |
| Who is in the family, ages in a month, stages | `familyContext`, `familySnapshot`, `settledSnapshot` (`personalize/family.ts`); `stageFor` (`meeting-guide/stages.ts`) | Retire per-month member types gradually (new resources use only the foundation) | — |
| Member colors | `familyColors`, `memberColors` (`family-colors.ts`), `ownerTag` | — | — |
| What they already own / wished for / activities and days / school start | `existingFor`, `wishedFor`, `activitiesOf`, `schoolStartFor` | — | — |
| Skill identity, age guidance, safety, cues, finish, Watch variations | `skills.ts` (`skillById`, `skillsForContext`, crosswalks) | — | Print-quality copy per skill (editorial) |
| Per-stage habit wording, ownership move, environmental support | `habit-library.ts` `byStage` + `recommend.ts` (`anchorFor`, simpler version when struggling) | Key habit items to skill ids (most already align: `pack-school-bag` ↔ `school-day-prep`) | Crosswalk table |
| Family's actual decisions (stage, cue, finish, paused, dismissed, launched) | `household_development` + `buildDevelopmentPlan` (`engine.ts`); agreements in `club_responsibilities` (`skill:<id>`) | — | Resource link on a plan step |
| Cue rules (no school cue for non-school child, etc.) | `cueFor`, `CUE`, `DEFAULT_CUE` (`personalize/cues.ts`) | — | — |
| WHEN, owner, DONE WHEN marks | `habitCue`, `ownerTag(s)`, `doneLine` (`personalize/marks.ts`, `club-marks.css`) | — | — |
| Owner assignment for shared jobs | `assignTasks` (`personalize/assign.ts`) | — | — |
| Her edits survive regeneration | `TaskEdits` (`personalize/edits.ts`), `taskEditor` (`personalize/editor.ts`) | Generalize to step lists (add/reorder) | — |
| Plan page, proof, print, approval, copy | `ClubPlanShell`, `ClubPlanScreen`, `ClubPlanDesktop`, `ClubPrintableProof`, `ClubPrintStyles`, `PlanResource`, `status.ts`, `screen.ts` copy mode | Add `context="resource"` beside `welcome` (no kit, deadline only when mailed) | — |
| Saving for a member | `plan/account.ts` (`club_resource_versions`, keyed by **edition slug**) | — | Storage keyed by resource instance, not month (§5d) |
| Monthly Family Meeting sheet | `ClubFamilyMeeting`, `plan/meeting.ts`, `family-meeting.ts` (`MeetingMonth`, examples with `finished`, `minAge`, `when`) | Make the meeting definition resource-shaped, not month-shaped | — |
| Weekly meeting check-ins and decisions | `WeeklyMeeting.tsx`, `DevelopmentCoach.tsx`, `household_development_decide` | — | — |
| Print formats | September cards, March rows, August routine rows, February step grid, October front/back | **Extract as format components** (§5c) without changing the twelve months | Coaching back as a standalone format |
| Entitlement | `club_has_access(household_billing_user(uid))`, `loadKitHousehold`, `ClubGate` | — | — |

---

## 4. Gap analysis: high-value responsibility-transfer resources

**Method.** For each candidate: does a frequent, reminder-heavy job have a reliable cue and an observable finish; is
it covered today (and how well: personalized, coaching, child-facing); can it be built from existing formats and art;
what are the safety limits. "Coverage" is what a member can print today, not what the public site sells.
Priority = reminder burden × gap × reuse − safety cost. No search or usage data was used (none was available).

| # | Resource (working title) | Skill id(s) | Best format | Today's coverage | Art available | Safety | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Ready for Tomorrow** (school things packed the night before) | `school-day-prep` (foundation `school-bag`) | Visual routine + coaching back | Partial: September card "My backpack", August routine rows; neither prepares by readiness or coaches a handover; the framework's own worked example | backpack, school-folder, water-bottle, lunch-box, calendar, putting-on-shoes | None | **P1** |
| 2 | **After-Dinner Kitchen Team** | `dishes`, `table`, `counters`, `kitchen` | Ownership chart (March format, single moment) + coaching back | March covers it as one moment of a rhythm; April covers dinner roles | place-setting, table-after-meal, washing-dishes, spray-bottle-and-cloth | Knives/hot items: adult-only rows | P1 |
| 3 | **Ready for Bed** (evening routine a child runs) | `evening-rhythm`, `teeth`, `hamper` | Visual routine | Public routine chart only; no Club resource | toothbrush, pajamas, made-bed | None | P2 |
| 4 | **Getting Dressed by Myself** (younger children) | `dressed` | Habit card / visual routine | September card (generic) | getting-dressed, shirt | None | P2 |
| 5 | **Unpack When I Get Home** | `after-school` | Habit card | August after-school chart (family-wide) | backpack, lunch-box | None | P2 |
| 6 | **Set the Table** | `table` | Skill guide | April partial; public guides | place-setting | Glass/knives by age | P2 |
| 7 | **Wipe the Bathroom Sink** | `bath-sink` | Skill guide + finish photo-free picture | Public bathroom guide | spray-bottle-and-cloth | Cleaning products: adult-chosen, labeled | P2 |
| 8 | **Start Homework Without Reminders** | habit `homework-start` (no skill id yet) | Habit card | Habit library only | doing-homework | None | P3 (add skill first) |
| 9 | **Feed the Pet** | `pet`, `pet-care` | Habit card + Watch variation | March row (pets only) | (March pet art) | Requires pets; adult checks | P3 |
| 10 | **Take Out the Trash** | `trash-small`, `trash` | Habit card | None | — (needs art) | Sharp/heavy | P3 |
| 11 | **My Own Laundry, Start to Finish** | `own-laundry` | Front/back | February (9+ guide) | february set | Machines | Covered; extend Watch only |
| 12 | **My Room Reset** | `room`, `floor` | Visual routine | October (area reset) | clear-floor, toys | None | Covered |
| 13 | **Make My Snack** | `snack` | Skill guide | June | snack icons | Knives/heat | Covered |
| 14 | **Choose and Start an Activity** | `independent-play` | Choice board | July | July set | None | Covered |

**Don't build next:** anything already covered by a month (11–14) until a family's development record shows a need the
month doesn't meet (e.g. prolonged Watch); anything without an existing illustration before the art is drawn in the
approved style; anything needing kitchen heat or appliances below the skill's supervision age.

**Responsibility Cards boundary (needs an owner decision, §7 D3).** `src/data/responsibilities.ts` says the
physical cards' three how-to steps and card layouts "never go on the website". A Club **skill guide** teaches steps,
which February already does for laundry with its own art and words. The proposal: skill guides use their own
authored steps, Letter layout (never card-sized), and never reproduce card text. Confirm before building #6–7.

---

## 5. Proposed shared resource architecture

### 5a. Layers

```
 skill library (exists)        resource definition (NEW, authored)         family data (exists)
 skills.ts: skill id, age      src/data/responsibility-resources/<id>.ts    familyContext + snapshot (profile)
 guidance, safety, cues,  ──▶  which skill(s), format, transfers, steps  ◀── household_development (decisions)
 finish, Watch variations      by readiness, cues, meeting, eligibility      club_responsibilities (agreements)
                                              │
                                              ▼
                       preparer (NEW, pure, one for all resources)
                       src/lib/responsibility-resources/prepare.ts
                       definition × family × records × month → PreparedResource state
                                              │
                         ┌────────────────────┼──────────────────────┐
                         ▼                    ▼                      ▼
               format renderers (extracted)   resource meeting guide   recommendation hook
               HabitCard · VisualRoutine ·    (four parts, from the    resourceForStep(step)
               SkillGuide · OwnershipChart ·  definition)              on engine output (pure)
               CoachingBack
                                              │
                                              ▼
              ONE host page on the existing shell: ClubPlanShell context="resource"
              /app/club/r/<resourceId>?for=<memberIds>&via=<month|meeting|library>
              proof · edit sheets · undo/restore · approve · print · one-time copy · meeting tab
```

Delivery methods are **parameters of one page**, not copies of it:

| Delivery | How it reaches the host page | Deadline | Persistence |
| --- | --- | --- | --- |
| Scheduled monthly Club resource (future months only) | A future `KitConfig` lists `resources: [id]`; the month page renders the host component | `clubEditingDeadline` **only when that month mails** | Edition slug (existing `club_resource_versions`) |
| Family Meeting recommendation | `DevelopmentCoach` step → "Print a guide for this" link | None | Resource instance (§5d) |
| On-demand library (parent picks) | `/app/club/resources` list filtered by eligibility | None | Resource instance |
| One-time copy | Existing copy mode (`setPersist(false)`) on any of the above | None | Not saved (existing behavior) |

The existing twelve months are **not migrated** (AGENTS.md, framework §12). They keep their pages, engines, keys and
approvals. New formats are *extracted copies* of their layouts into shared components; the months can adopt them
later only by a separate, reviewed change.

### 5b. The resource definition

```ts
// src/data/responsibility-resources/types.ts (proposed)
export type Transfer = 'remember' | 'initiate' | 'know-how' | 'complete' | 'recognize-finished';
export type ResourceFormat = 'habit-card' | 'visual-routine' | 'skill-guide' | 'ownership-chart';

export interface ResponsibilityResource {
  id: string;                    // stable forever, kebab-case: 'ready-for-tomorrow'
  version: number;               // bump on copy change; saved instances keep theirs
  title: string;                 // printed title
  summary: string;               // one line for the library and recommendations
  skills: string[];              // canonical skill ids (skills.ts); first is primary
  transfers: Transfer[];         // what the paper carries (annotation, never scored)
  outcome: string;               // plain-language intended outcome
  format: ResourceFormat;
  coachingBack: boolean;         // October-style parent side
  scope: 'child' | 'shared';     // one child per front, or one family sheet
  readiness: {                   // GUIDANCE, never a gate (framework: age suggests, never limits)
    typicalAge: { from?: number; to?: number };
    prerequisites: string[];     // skill ids, informational; family can override
    signsReady: string[];        // observable, for the parent side
  };
  relatedHabits?: string[];      // habit-library ids
  cue: { suggestions: string[]; avoidFor?: ('no-school' | 'no-children')[] };  // via personalize/cues.ts
  steps: Array<{                 // age-appropriate actions
    id: string; text: Record<'preschool' | 'early' | 'middle' | 'teen', string | null>;
    icon: string; optional?: true; requires?: Requires;       // Requires from club/types.ts (pets, school…)
    fromActivity?: ActivityCategory[];                         // e.g. "Swim bag on Mon & Wed"
  }>;
  finished: Record<'preschool' | 'early' | 'middle' | 'teen', string>;
  watchVariations: string[];     // "If tomorrow is different"
  parentSupport: { model: string; assist: string; watch: string; handOver: string; avoid: string[]; setup: string[] };
  safety?: { supervision: string; note: string };
  placement: string;             // "By the front door, at their eye level"
  printable: { sheetsPerChild: 0 | 1; sharedSheets: number; orientation: 'portrait' };
  editable: Array<'cue' | 'steps' | 'step-text' | 'finished' | 'placement' | 'variation' | 'title-name' | 'note'>;
  meeting: { focus: string; talk: string[]; part: string; practice: string; followUp: string[] };
  illustrations: string[];       // existing asset paths only
  eligibility: {
    suggestWhen: Array<'wished-for' | 'priority' | 'challenge' | 'season' | 'agreed-skill' | 'needs-support'>;
    suppressWhen: Array<'launched' | 'dismissed' | 'paused' | 'already-owned' | 'printed-recently' | 'too-many-active'>;
  };
}
```

A validator (`resourceProblems()`, like `kitProblems()`) and a test file check every definition: skill ids exist,
illustrations exist on disk, no "Mom/Dad/parents" in child-facing text, no rewards/points/streak words, no step below
a skill's supervision age without `safety`, every stage has a finish line, text fits field limits at print size.

### 5c. Formats (extracted, not invented)

| Format | Reference to extract from | Child side | Parent side |
| --- | --- | --- | --- |
| **HabitCard** | September `JanuaryHabitCards`: quarter-sheet cards, AFTER THIS / I DO THIS / KEEP THE REMINDER, cut lines | 1–2 cards (one per child or per habit) | "Start with one habit" strip; optional CoachingBack |
| **VisualRoutine** | August routine chart rows (number, icon, step, WHEN) + October front (cue panel, finish box) | Cue panel → 3–6 picture steps → DONE WHEN → "If tomorrow is different" | CoachingBack |
| **SkillGuide** | February step grid (2×2 or 2×3 illustrated steps, finish line, adult-only callout) | Steps with pictures, safety callout | CoachingBack |
| **OwnershipChart** | March rows (owner color bar, name, icon, job, each/together, CUE, FINISHED WHEN, New habit wash) | One shared sheet | Coaching strip or CoachingBack |
| **CoachingBack** | October back (ladder, if-then panels, promise) rewritten to doctrine: *Show it · Do it together · Let them lead, coach the quality · Hand it over* in parents' words, never stage names; no "Mom" | — | Why it matters, this week's move (by family-chosen stage when a record exists, else all four as a ladder), what to say and not say, signs it's ready to hand over, setup, safety |

Shared print rules for all formats: one printable-owned type scale (Georgia for display, **a fixed sans token owned
by the format, not the host page's `--font-sans`**), the established sage/charcoal palette and month tints
(`month-tints.ts`), member marker colors with names, `habitCue`/`ownerTag`/`doneLine`, 816×1056 sheets marked
`data-plan-sheet`, size steps that tighten before anything clips (March's approach), no checkboxes or tracking.

### 5d. Saving, approval and the agreement boundary

- **Prepared state** follows "saved means settled": the instance stores its `FamilySnapshot`, the development record
  revision it read, and the definition `version`; it's regenerated only on "Restore prepared plan".
- **Instance key:** `resourceId + sorted memberIds` per household. Phase 2 keeps it tab-only (the current prototype
  pattern). Phase 4 needs an **additive** table (e.g. `club_resource_instances`: household, resource_id, member_ids,
  state, approved fingerprint, delivery, timestamps) or an approved generalization of `club_resource_versions`.
  That is a migration and needs owner approval. It stores *documents*, never agreements or stages, so it isn't a
  parallel household/agreement datastore.
- **Approval ≠ agreement.** Approve checks the print fingerprint only. A shared responsibility is created or changed
  only by the existing explicit paths: "We agreed" (`household_development_decide` / `saveAgreement`, source
  `skill:<id>`). The host page may *offer* "Add to our plan" after printing, with the same wording and buttons as the
  weekly meeting, never as a side effect of approve, print or download.

### 5e. Follow-through: one vocabulary, mapped onto what exists

No new statuses. The development record is canonical for a child × skill; the brief's five states are views of it:

| Brief | Stored as (existing) | Shown to parents |
| --- | --- | --- |
| Suggested | Engine output only (nothing stored); "Not now"/"Not for us" store paused/dismissed with no stage | "An idea for Mateo" |
| Agreed to practice | Record `active`, stage model/assist, linked agreement | "We're starting" |
| Practicing | Record `active`, stage assist/watch | "Practicing" |
| Needs more support | Last check-in `not-yet`/`partial`, or a step-back decision | "Needs more support" (the engine already suggests easier steps or another cue) |
| Independently owned | Record `launched` (only via "Hand over responsibility") | "Theirs" |

`ProgressStatus` (follow-through, 20261204) and `KitItem.levels` stay for their existing features; new resources
neither write nor read them. Follow-up questions come from the resource's `meeting.followUp` into the existing
weekly check-in (Let's Talk), at the engine's existing cadence (6+ days active, 28 launched). Once `launched`, the
resource's `suppressWhen: launched` keeps it out of recommendations; the family can still open it on demand.

### 5f. Recommendations

Add one pure function beside the engine, no change to its ranking: `resourceForStep(step, records, catalog)` returns
at most one resource for a step the engine already chose, with a reason built from the engine's `why` ("Because you
said you'd like Mateo to pack his own bag" / "Mateo's check-in said *partly*: a picture routine can help"). Rules:
never for a dismissed/paused/launched skill; never more than the engine's existing limits (one step per child, two
new per meeting); never for a resource printed for that child in the last 30 days while its record is active; never
just because the resource exists. Club only (the engine layer already is).

### 5g. Membership

Free: every public tool, guide and chart stays as is. Club: personalized preparation, recommendations, the host page,
saving and approval (checked with the existing `club_has_access`). The monthly offer copy reads "One personalized
resource and one printed mailing for each month" (`membership.ts` `PLANS`); an on-demand library is additional value,
but **that copy, pricing, billing and entitlements are not changed** without the owner (§7 D5).

---

## 6. Prioritized implementation plan

Each phase is one reviewable PR (or a small set) and follows AGENTS.md's PR checklist (skill, MAWL/habit/context/
choice behavior, where choices save, fallbacks, tests for minimal intake, age variation, prolonged Watch, rejection,
family override).

| Phase | Scope | Touches production? | Exit criteria |
| --- | --- | --- | --- |
| **0. Decisions** | Owner answers D1–D6 (§7) | No | Written in this doc |
| **1. Foundation** | `ResponsibilityResource` type, validator, tests; skill ↔ habit-item crosswalk; editorial pass on the skills the first two resources use; printable font token; `ClubPlanShell context="resource"` (no kit, no deadline) | No | Validator green; existing twelve months byte-identical in snapshot tests |
| **2. First resource** | *Ready for Tomorrow* (§8): VisualRoutine + CoachingBack formats extracted, preparer on `familyContext`, host page `/app/club/r/ready-for-tomorrow`, tab-only save and approval, meeting tab from the definition, sample families | No (static page, Club-gated, samples work) | §8 test matrix passes at 375/390/768/1100/1440; print = sheet count in Safari and Chrome; owner design review of the real sheet |
| **3. Meeting hook** | `resourceForStep` + one link in `DevelopmentCoach`; library list at `/app/club/resources` (eligible only) | Only if 20261207 is live (else the layer stays hidden, as today) | Browser QA like `family-development-qa.mjs`: free family sees nothing; dismissed never resurfaces; approval never creates an agreement |
| **4. Persistence** | Additive instance storage + server approval | **Migration: needs approval**, backup, preflight/verify/rollback like 20261207 | Two adults, conflict, offline, rollback rehearsed |
| **5. Second and third formats** | *After-Dinner Kitchen Team* (OwnershipChart from March), one SkillGuide (after D3) | No | Same matrix |
| **6. Library growth** | Two resources per cycle from §4, each with a definition, validator pass, editorial and print QA | No | Repeatable checklist (below) |
| **Later** | A future month that schedules a resource by id; optional adoption of shared formats by old months (separate decision each) | — | — |

**Repeatable checklist for each new resource:** definition file → validator → editorial pass (brand voice; no
"Mom"; age wording) → illustrations from the catalog only → preparer cases (no profile, one child, 4 children,
toddler + teen, homeschool, no birth year, long names like "Maximilian-Alexander", 6 steps with long custom text,
activity days present/absent) → print proof in Safari + Chrome → owner review of the sheet → ship behind the
existing Club gate.

---

## 7. Decisions owed (the owner's, not engineering's)

- **D1. First resource.** Recommend *Ready for Tomorrow* (§8): it is the framework's own worked example, high
  reminder burden, existing art, no safety risk.
- **D2. Where it lives.** Recommend a Club on-demand resource first (no mailing, no deadline), then eligible as a
  future month's scheduled resource.
- **D3. Skill guides vs the physical Responsibility Cards** (§4): may the Club print its own illustrated steps for a
  skill that a card also teaches?
- **D4. Coaching-back wording** to replace October's "Remind / Help start / Let them finish" ladder for new
  resources: *Show it · Do it together · Let them lead · Hand it over* (October itself unchanged).
- **D5. Membership copy** for on-demand resources (no billing or entitlement change either way).
- **D6. Instance persistence** (Phase 4 migration) once Phase 2 is reviewed.

---

## 8. Interactive preview proposal: *Ready for Tomorrow*

**Responsibility transferred:** getting school things ready the night before (skill `school-day-prep`, foundation
`school-bag`; habit item `pack-school-bag`). **Transfers carried:** remember (cue panel + card by the door),
initiate (the cue is an existing evening event), know-how (picture steps by readiness), complete, recognize finished
(DONE WHEN: "My bag is packed and by the door."). **Outcome:** fewer evening and morning reminders about school
things. Format: VisualRoutine front per child + one shared CoachingBack.

### 8a. What's prepared, from what (never invented)

| Printed element | Source, in order | When unknown |
| --- | --- | --- |
| Child's name, color | `familyContext` members, `familyColors` | — (a child is required; no children → resource not offered) |
| Wording level | Age in the month → stage (`stageFor`); **overridden by the family's record** (e.g. Watch adds "If tomorrow is different") | Age unknown → `early` wording, never more |
| Cue ("After dinner") | Family's agreement for `skill:school-day-prep` → confirmed cue in the record → habit item anchors, first that passes `cueFor` | First suggestion, flagged in the app as "a starting idea" (not on paper) |
| Steps | Definition steps for the stage; "School folder in my bag", "Water bottle filled", "Bag by the door"; "Check tomorrow on our calendar" from `middle` | — |
| Activity extra ("Swim bag on Mon & Wed") | `activitiesOf(child)` with days | Omitted (never an assumed bag or day) |
| Lunchbox step | Optional, **off** by default (we don't know if they pack lunch) | Off |
| Placement | Definition placement; habit item support ("A hook by the door at the right height") on the back | — |
| School vs lessons | Profile school type; homeschool → offered only if a school activity names the child, wording "lessons" | — |
| Already owns it | `existing` responsibility or launched record → not recommended; on-demand open shows "Already theirs" with a print option | — |

### 8b. Mobile (390px), on the existing plan screen

```
┌──────────────────────────────────────┐
│ organized family.                    │ app header (unchanged)
├──────────────────────────────────────┤
│ FAMILY MEETING CLUB · READY-MADE     │ one uppercase label
│ Ready for Tomorrow                   │ serif 34px
│ Prepared for Mateo · Sample family   │ data-plan-source
│ [ This resource | Family Meeting ]   │ existing ClubFamilyMeeting switch
│                                      │
│ ○ Not approved yet · Yours to keep   │ ClubPlanStatus, no deadline (not mailed)
│ ┌────┬────┐ Your printable    View › │ compact proof: Mateo front · back
│ └────┴────┘                          │
│ Why this, now                        │ only when it came from a recommendation:
│ You said you'd like Mateo to pack    │ the engine's reason, verbatim
│ his own bag.                         │
│ ─────────────────────────────────────│
│ WHEN   After dinner           Change │ cp row → sheet: cue chips (cueFor) + own words
│ STEPS  4 steps                Change │ sheet: on/off, reword, reorder, add (max 6)
│ ✎ School folder in my bag            │ dotted underline = editable on paper too
│ ✎ Water bottle filled                │
│ ✎ Swim bag on Mon & Wed  (from your  │ provenance line, app-only
│   family page)                       │
│ ✎ Bag by the door                    │
│ DONE WHEN  My bag is packed…  Change │
│ WHERE IT LIVES  By the front door    │
│ WHO  Mateo                 + Sofia   │ add a child → second front, same back
│ ─────────────────────────────────────│
│ Undo · Restore prepared plan         │ undo last change; restore asks first
├──────────────────────────────────────┤
│ [ Approve ]   [ Print ]   ⋯ copy     │ ClubActionBar (existing)
└──────────────────────────────────────┘
```

Desktop (≥1100px): the existing `ClubPlanDesktop` rail (title, status "Yours to keep", Make changes / Approve /
Download and print, whose family, the same rows), the sheets at full size beside it. Clicking an editable phrase on
the sheet opens its edit sheet, as March and October do. Every change repaints the proof immediately through
`clubPlan.update`; Done keeps, Cancel restores the state from when the sheet opened.

After printing (never before, never automatic), one quiet line: *"Want this on Mateo's list? Add to our plan"* →
the meeting's existing "We agreed" flow, which asks "Where is Mateo with this?" with the parents' words for stages.

### 8c. The printed sheets (US Letter, 816×1056)

**Front, one per child (child-facing, no phone needed):**

```
 FAMILY MEETING CLUB                                   MATEO ● (his color)
 Ready for Tomorrow
 My school things, ready the night before.

 ┌ WHEN ────────────────────────────────────────────┐
 │ 🕓  After dinner                                  │   habitCue, large
 └───────────────────────────────────────────────────┘
  1  [school-folder]  School folder in my bag
  2  [water-bottle]   Water bottle filled
  3  [backpack]       Swim bag too · Mon & Wed            only with activity days
  4  [putting-on-shoes] Bag by the door, next to my shoes
 ┌ DONE WHEN ───────────────────────────────────────┐
 │ My bag is packed and by the door.                 │   doneLine
 └───────────────────────────────────────────────────┘
 If tomorrow is different: early start? Pack it right after school.   Watch only
 ✂ - - - - - - - - - - - - - - - - - - - - - - - - - -
 [ card ] AFTER DINNER → MY BAG BY THE DOOR · Mateo       optional cut-out, September style
```

No checkboxes, days of the week grid, stars or tallies. Younger wording (`early`): three steps, more picture, "A
grown-up checks with me at first." Older (`middle`/`teen`): adds "Check tomorrow on our calendar" and drops the
cut-out card.

**Back, once (parent-facing coaching guide):**

```
 Handing over: school things                       for Mateo
 Why it matters: one less thing to remember for him every night, and for you every morning.
 THIS WEEK                                 (the family's stage if recorded; otherwise the ladder)
  Show it      Pack it side by side once. Point at the finish: bag by the door.
  Together     Let him do each step; you hand him what's missing.
  Let him lead At the cue, wait. Point to the sheet instead of reminding.
  Hand it over When it's happened on ordinary and unusual days, it's his. (Your call, not the calendar's.)
 WHAT TO SAY / WHAT TO SKIP                 SET IT UP
  "What does the sheet say?"                 A hook by the door at his height.
  Skip: packing it for him "just this once". The sheet where he packs, at eye level.
 NOT YET? Make it smaller (one step), or move the cue. It isn't a failure.
 FOR YOUR NEXT FAMILY MEETING: How did the bag go this week? Did it happen without a reminder?
```

**Family Meeting tab (ten minutes, existing four parts, from `meeting` in the definition):** Our Focus (2) "Mornings
start the night before" · Let's Talk (3) "What do we forget most often?" "Where should bags live?" · Everyone's
Part (3) Mateo: his bag; grown-ups: the hook and a calendar everyone can read; Sofia (if eligible): her own bag ·
Let's Practice (2) "Pack it together now, then put it by the door." The meeting sheet prints only in the meeting
view (existing `data-meeting-sheet`).

### 8d. Test matrix for the preview

Rivera sample and generated households: no profile answers; one child age 5 (early wording, three steps); two
children 7 and 10 (two fronts, one back, each in their own color); a 15-year-old (teen wording, no card); a
homeschooling family without school activities (not offered; on-demand opens with "lessons" wording only if a school
activity names the child); activity with and without days; child already owns it (not recommended); record in Watch
(variation line shows); record paused or dismissed (never recommended; on-demand still opens); long names and six
custom steps of 80 characters (size steps tighten, never clip, one page per sheet); approve → edit → "Changed since
you approved"; copy mode leaves the saved plan untouched; restore prepared plan after edits; print from proof, phone
and desktop in Safari and Chrome with sheet count = page count; axe WCAG 2.1 AA; 44px targets; no edit affordance in
print; free family sees the Club gate; nothing creates an agreement without "We agreed".

---

## 9. Owner decisions, round 2 (2026-11-29)

- **D1–D5 approved**, with these qualifications: responsibility transfer is a **core promise of Organized Family**,
  not an add-on Club feature. The app's two core promises are (1) help couples identify what matters, what needs
  discussion and what needs their attention, and (2) help parents progressively transfer age-appropriate
  responsibilities to their children through timely, personalized resources.
- **D3 (skill guides):** approved as proposed: the Club prints its own illustrated steps; never the physical cards'
  text or card layouts.
- **D4 (coaching names):** MAWL stays internal; families read **Show it · Do it together · Let them lead · Hand it over**
  (`FOCUS_LABEL`, `src/lib/responsibility-resources/types.ts`). The engine's existing in-app phrasing
  (`language.ts`, "I'll show them how"…) is kept as the explanatory line under each name.
- **D6 (instance persistence migration): deferred** until the first interactive prototype is reviewed and approved.
- Coaching copy must be written for each skill, never the skill library's generated text (enforced by the validator).
- Personalization must change content, steps, pictures, cues and complexity, not just names, and never invent details.

## 10. Production status of the development records (read-only, 2026-11-29)

Inspected through the Supabase connection with catalog queries and row counts only (no row contents read, nothing
written):

| Item | Production |
| --- | --- |
| Migration `20261207000000 family_development_records` | **Applied** (listed in production's migration history) |
| Tables `household_development`, `household_development_events` | Present |
| Functions | `household_development`, `household_development_decide`, `household_development_ensure_agreement`, `household_development_json` |
| Rows | 2 records and 2 events, in 1 household |
| Migration `20261204 agreement_follow_through` | **Not applied** (no `progress` / `checked_on` / `barrier` columns on `club_responsibilities`) |
| Also not in production's history | `20261130`, `20261202`, `20261203`, `20261205`/`06` under those names, `20261210 app_events` |

So the repository docs that say 20261207 is "not applied" (`FAMILY_DEVELOPMENT_ENGINE.md`, `RESOURCE_ALIGNMENT.md`,
`APP_STORE_LAUNCH.md`) are **out of date**: the MAWL layer's storage is live. The follow-through `ProgressStatus`
vocabulary is not, which supports keeping follow-through on the development record only (§5e).

## 11. Design tokens (explicit; source: `src/styles/responsibility-print.css`)

Taken from the shipped March, September and October sheets and the shared Club marks, not invented. Every
responsibility-resource format uses these and nothing from the host page.

### 11a. Typography: the printable owns its faces

**Resolution of Figtree vs Montserrat.** Neither the app's Figtree (`src/styles/v17.css`) nor the site's
`'Montserrat Variable'` (`global.css`) is a printable face. Measured in the app today (Chromium, `CSS.getPlatformFontsForNode`):
October's sheet names `Georgia` and `Montserrat` but renders in **system fallbacks** (Liberation Serif/Sans on
Linux; Georgia and Arial on Apple devices, because the plain `Montserrat` family is never loaded), and January's
renders in **Figtree** because it inherits the app's `--font-sans`. **Intended printable typography: Georgia's design in
the display role and Montserrat for text, from bundled files** — the same decision the worksheet PDFs
(`docs/club/WORKSHEET_PDF.md`) and the September cards (`'JHC Gelasio'`, `'JHC Montserrat'`) already made.

| Token | Face (file) | Weights | Use |
| --- | --- | --- | --- |
| `--rr-serif` → `'OMC Print Serif'` | Gelasio, SIL OFL, Georgia's metric-compatible open stand-in (`/fonts/worksheet/gelasio-400.ttf`, `-400-italic`, `-600-italic`) | 400, 400 italic, 600 italic | Titles, cue, finish title, numbers, motto, quotes |
| `--rr-sans` → `'OMC Print Sans'` | Montserrat, SIL OFL (`/fonts/worksheet/montserrat-400/500/600.ttf`) | 400, 500, 600 | Steps, body, labels |

Georgia itself can't be embedded (Microsoft license) and Georgia Pro is a licensed Monotype face; if a web license
is bought, it can replace Gelasio in this one token.

| Role | Size (px on the 816 × 1056 sheet) | Face / weight |
| --- | --- | --- |
| Kicker, small caps labels | 10–11, tracking .14–.16em, uppercase | Sans 600 |
| Sheet title | 44 (density 4: 36) | Serif 400 |
| Subtitle | 17 italic | Serif 400 |
| Cue ("After dinner") | 32 (26) | Serif 400 |
| Section heading ("What do I do?") | 26 (21) | Serif 400 |
| Step text | 19 → 17.5 → 16 → 15 → 13.5 by density; younger children +1 | Sans 500 |
| Step number | 18 italic | Serif 400 |
| Finish title / text | 22 / 15 | Serif 400 / Sans 500 |
| Guide title / section heads | 34 / 19 | Serif 400 |
| Guide body | 11.2–13, never below 10.4 | Sans 400 |
| Meeting part titles / body / questions | 22 / 14 / 16 italic | Serif / Sans / Serif |
| Footer motto / caps | 20 italic / 9 | Serif / Sans 600 |

### 11b. Color

| Token | HEX | Source | Use |
| --- | --- | --- | --- |
| `--rr-paper` | `#FFFFFF` | all sheets | Paper |
| `--rr-ink` | `#3F3B39` | `month-tints.ts` INK, `club-marks.css` | Body text, illustrations (prepared icons are recolored to this ink) |
| `--rr-ink-soft` | `#5B5550` | club-marks done line | Secondary text |
| `--rr-title` | `#4B6855` | October cue | Titles, cue, finish title |
| `--rr-accent` | `#5F7767` | October | Kickers, rules that carry meaning, the "here" rung |
| `--rr-label` | `#617D67` | October cue label | Small caps on washes (≥ 4.5:1 on `--rr-wash`) |
| `--rr-wash` | `#DFEAE3` | October cue box | "When do I start?" panel, top rule |
| `--rr-wash-soft` | `#EDF3EC` | October chips | Finish chips |
| `--rr-panel` | `#F7F7F2` | October back | Coaching and meeting panels |
| `--rr-rule` / `--rr-rule-warm` | `#DEE5DD` / `#E7DDD4` | October / March | Hairlines |
| `--rr-tint-1/2/3` | `#FAF5EB` / `#F1E6DE` / `#EDF2EC` | October job cards | Step rows, in turn |
| `--rr-cue-bg` | `#F3EEE7` | club-marks WHEN | Cue chip |
| Coaching "this week" | `#E2EDE5` | October "Fewer reminders" | Per-child focus box |

**Color guard.** The app's V21 stylesheet sets every text element to `#000 !important` (`src/styles/v21.css` line 13).
Measured: October's title is `#506255` on `/club/october-preview` and **black inside `/app/club/october`**, on screen
and in print; March's names lose their member inks the same way. Responsibility sheets write each color as `--rr-c`
and apply it in a cascade layer (`@layer rr-print-guard`), whose `!important` outranks unlayered `!important`, so the
sheet looks the same in the app, on the public site and on paper (QA check "sheet title keeps its sage in the app").

### 11c. Family member colors

From `src/data/club/family-colors.ts` (`MARKER_COLORS`, saved per member in `household.preferences.colors`, children
first in family order), with `ink` from `personalize/colors.ts` (`inkOf`, readable at 10px ≥ 4.5:1):
Blue `#2B6CB0` · Green `#2F855A` · Purple `#6B46C1` · Pink `#C53F7E` · Orange `#D9661F` · Teal `#18808B` · Red
`#C53030` · Brown `#8B5A2B`; neutral `#9A918B` / ink `#4D4544`. On a sheet: the child's dot and name (`.rr-for`), the
"If tomorrow is different" rule, the guide's per-child box and ladder tags (`ownerTag` markup). Color is never alone:
the name is always printed. Rivera sample: Sofia blue, Mateo green, Elena purple, Ana pink, Luis orange.

### 11d. Illustrations and icon style

Existing approved hand-drawn pencil-line art only, prepared for print by `scripts/prepare-responsibility-icons.py`
into `public/images/club/responsibility-icons/` (alpha haze removed as August does; the two JPG originals have their
white background turned into transparency; trimmed; ≤ 480px):

| Prepared file | Source | Used for |
| --- | --- | --- |
| `plan-the-week.png` | `assets/icons/ofc/routines/plan-the-week.png` | Check tomorrow |
| `doing-homework.png` | `public/images/club/icon-library/doing-homework.png` | Homework / folder |
| `water-bottle.png` | icon-library | Water bottle |
| `lunch-box.png` | icon-library | Lunchbox (off by default) |
| `sneakers.png` | icon-library | Activity gear (sports, lessons, clubs from the family page) |
| `shoes-and-coat-away.jpg` → `.png` | `assets/icons/ofc/routines/shoes-and-coat-away.jpg` | By the door |
| `backpack.png` | icon-library | Door card |
| `putting-on-shoes`, `book-stack`, `evening-reset` | icon-library | Prepared, not yet used |

Style: monochrome pencil line, ~2–3px stroke at 300px width, no fill, small motion ticks; shown on the step tints at
44–84px (×1.45 for younger children). The WHEN clock is the approved monochrome SVG glyph
(`assets/icons/ofc/updatedicons/svg/clock.svg`, filled `#545454`) used by every Club cue. **No new illustration was
drawn.** A future resource that needs art the collection lacks must commission it in this style, not substitute the
flat SVG glyph set (`updatedicons/svg`), which is a different family.

### 11e. Page, margins and spacing

US Letter portrait, `816 × 1056px` = 8.5 × 11in at 96px/in; `@page{size:letter portrait;margin:0}`. Inner padding
44 / 56 / 32px (≈ 0.46 / 0.58 / 0.33in, inside every printer's unprintable edge). Vertical rhythm `--rr-gap` 18px.
**Density steps** (data-density 0–4) tighten gap, icon size and type before anything can clip; `fitSheet()` measures
the sheet with its real fonts and picks the first step that fits; if none fits, the sheet is outlined, the editor
names it and **Approve is disabled**. Rounded panels 9–12px; hairline rules 1px. Printing hides everything but the
sheets and pads the document for WebKit exactly as `ClubPrintStyles.astro` does.

### 11f. Shared layout components (formats)

| Component | File | Structure (every sheet) |
| --- | --- | --- |
| `childSheet` (VisualRoutine) | `src/lib/responsibility-resources/render.ts` | Top rule + kicker + child's name in color · title + subtitle · **When do I start?** panel (cue + support line by focus) · **What do I do?** numbered picture steps (rows for 9+, 2–3 across for younger) · **How do I know I'm finished?** box + chips · optional "If tomorrow is different" · optional cut-out door card · motto + footer caps |
| `guideSheet` (CoachingGuide, October's back) | same | Title + for whom · why · **This week** per child · **Four steps to handing it over** ladder with each child tagged where they are · Say this / Try not to · Set it up once / When it isn't working · When to hand it over / At your next Family Meeting |
| `meetingSheet` | same | Four parts with minutes: Our Focus · Let's Talk · Everyone's Part (everyone named, in color) · Let's Practice · "nothing is decided until your family says so" |
| `fitSheet` | same | Density stepping (above) |

## 12. What was built (reference implementation)

| Layer | File | Notes |
| --- | --- | --- |
| Definition type | `src/lib/responsibility-resources/types.ts` | `ResponsibilityResource`, `FOCUS_LABEL`, `Transfer`, steps by band, focus copy, guide, meeting, eligibility |
| The resource | `src/data/responsibility-resources/ready-for-tomorrow.ts` | Skills `school-bag` → `school-day-prep`; all copy written for this job |
| Registry + validator | `src/data/responsibility-resources/index.ts` | `resourceById`, `resourcesForSkill`, `resourceProblems()`: unknown skills/tokens, icons on disk, lengths, step counts, finish lines, **no Mom/Dad/parents, rewards, points, guessed pronouns or skill-library template sentences** |
| Preparer | `src/lib/responsibility-resources/prepare.ts` | Pure. `familyContext` (ages, stages, colors, activities, wishes, school), records, edits → per-child sheet; `prepareGuide`, `prepareMeeting`, `fingerprint` |
| Recommendations | `src/lib/responsibility-resources/recommend.ts` | `resourceForStep(engineStep, child, ctx, records)`: only alongside the engine's step |
| Follow-through | `src/lib/responsibility-resources/follow-up.ts` | Five states read from the development record; sheet advice (keep / smaller / different night / retire) |
| Formats | `src/lib/responsibility-resources/render.ts`, `src/styles/responsibility-print.css` | §11f |
| Prototype controller + page | `src/lib/responsibility-resources/lab.ts`, `src/pages/app/club/lab/ready-for-tomorrow.astro` | Sample-only, tab-only |
| Tests | `tests/responsibility-resources.test.ts` (23) | AGENTS.md cases: minimal intake, age variation, prolonged Watch, rejection, family override; never invent; restore; fingerprint; settled snapshot; engine integration |
| Browser QA | `scripts/e2e/responsibility-lab-qa.mjs` | Views at 390/768/1440, fit, fonts, colors in the app, no edit marks in print, PDF page = sheet count; `--capture` refreshes the comparison images |
| Print art | `scripts/prepare-responsibility-icons.py` → `public/images/club/responsibility-icons/` | §11d |
| Comparison captures | `public/images/club/lab/compare-*.webp` | Existing March, September, October sheets (Rivera, read-only) |

**How personalization goes beyond the name (Rivera, Dec 2026).** Sofia (10, school, soccer Tue & Thu, family wished
she'd pack her bag) gets the 9–12 wording, five picture rows including "Find out what tomorrow needs" and "Soccer
tomorrow? Pack my soccer things too · Night before: Mon & Wed", the Let-them-lead support line and an "If tomorrow is
different" line. Mateo (7, school, no activities) gets three large picture cards three across, "Three little jobs.
Then I'm ready.", the Do-it-together line, a simpler finish line and a cut-out door card. Elena (4, not in school) is
not offered a sheet and gets an optional part in the meeting. Lunch is off for everyone because the profile doesn't
say who takes lunch. With no profile answers, no activity step appears; a homeschooling family isn't offered it.

**Delivery-agnostic.** Nothing in the definition, preparer or formats knows about months, deadlines or mailing.
`ResourceState` is the same for a future monthly kit, a meeting recommendation, the on-demand library and a one-time
copy; the page decides only whether a deadline applies (the prototype shows "no editing deadline (on demand, not
mailed)"). The sheets carry the Club print markers (`data-plan-sheet`, `data-plan-sheet-end`, `data-meeting-sheet`),
so they can sit in `ClubPlanShell` unchanged once the shell gets a resource context (§13, decision R2).

**Agreement boundary.** Approve checks the print fingerprint only. The only way to a record is an explicit
"Add to our plan" / "We agreed" (in the prototype: a sample record in the tab, shaped exactly like a
`household_development` row). The page's "Where is Sofia with this?" choice changes the sheet only and is labeled so.

### 12a. The prototype, step by step (`/app/club/lab/ready-for-tomorrow`)

1. **In the Family Meeting** — the real engine on the Rivera sample: Sofia's step (`school-bag`, "You said you'd like
   Sofia to take on packing their school bag") with Ready for Tomorrow attached and a live thumbnail; Mateo's step
   (`evening-rhythm`) honestly shows "No ready-made resource for this one yet"; Elena has no step.
2. **The resource** — rail: approval status ("no editing deadline"), who it's for (Elena disabled with the reason),
   where each child is (four approved names + "Not sure yet"), when they start (cue chips + own words), steps
   (on/off, reword, reorder, add, Make it smaller), finish line, different-night line, door card, "How this sheet was
   prepared"; Undo; Restore prepared plan; Approve / Download and print / Make a one-time copy. Preview: each child's
   sheet and the guide at full size; tapping a dotted phrase on the sheet opens its editor. Phones: compact preview card
   → full-screen proof, action bar above the app tab bar.
3. **Ten-minute meeting** — the companion sheet and the explicit "We agreed" step per child.
4. **A week later** — the engine's real check-in question by stage; answers update the sample record; the state chip
   (Agreed to practice → Practicing / Needs more support → Independently owned), sheet advice, "Print a smaller sheet",
   "Hand it over to Sofia" (explicit) and "Step back a little". After hand-over the resource is no longer offered.
5. **Side by side** — March, September, October front and back captured from their pages, next to Sofia's sheet,
   Mateo's sheet and the guide; and a Sofia-vs-Mateo table of every difference.

### 12b. Verification

- `npx vitest run tests/responsibility-resources.test.ts`: **23/23**. Full suite: 1759 passed, 1 failed
  (`tests/pinterest-feed.test.ts` "ships every image as a JPEG": Pinterest product-feed images, unrelated, not touched).
- `npx astro check`: 0 errors.
- `node scripts/e2e/responsibility-lab-qa.mjs`: **all checks pass** — 15 view checks (5 views × 390/768/1440, no
  horizontal overflow, no script errors), colors in the V21 app, and for one child, two children and six full-length
  custom steps: every sheet fits (densities d1–d4), bundled faces, no edit marks in print, and a Chromium Letter PDF
  with **exactly one page per sheet** (2, 3 and 1-page sets).
- Clicked through: open from recommendation → add Mateo → choose stages → edit cue from the sheet → approve → change →
  "Changed since you approved" → Undo → approved again → one-time copy → done → We agreed → check-in "Sometimes" →
  Needs more support → hand over → owned → no longer offered.
- **Safari/WebKit not tested**: WebKit isn't installed in this environment (the QA script runs it automatically where it
  is). The print CSS uses the same WebKit padding as `ClubPrintStyles`, which `tests/club-plan-print.test.ts` models but
  which has not been confirmed on an iPhone either. Needs a real Safari check before approval.
- Not tested: VoiceOver; real iPhone print dialog; the iOS app bundle.

## 13. Blockers and decisions before going further

**Bugs found in existing, live code (not changed here):**

1. **The engine suggests a foundation skill after its successor was handed over.** With `school-day-prep` launched for
   Sofia, `buildDevelopmentPlan` suggests `school-bag` again (its candidate filter checks only the same skill id, not
   `PROGRESSIONS` successors). Production has development records, so this can reach a family. The resource layer now
   refuses to offer a resource for any skill the family launched, paused or dismissed, but the engine's own suggestion
   still appears. Fix belongs in `engine.ts` (skip a skill whose successor the child launched) with a test — needs your
   go-ahead because it changes the live meeting.
2. **V21 recolors every Club printable inside the app** (§11b), on screen and in print. Fix options: scope the V21
   rule away from `[data-plan-sheet]`, or adopt the color guard in each month's stylesheet. Touches existing monthly
   pages → needs your decision.
3. **Existing printables render in fallback fonts in the app** (§11a). Same decision: move them to the bundled print
   faces, or leave them until each month is revisited.
4. **Docs out of date** on 20261207 being unapplied (§10).

**Architecture decisions needed:**

- **R1. Where the resource lives in the product.** Given the two core promises, recommend: the resource is surfaced
  from the weekly Family Meeting's Everyone's Part (where the engine's step already is) and from the child's row in
  Family, and opened in the Club plan shell; the on-demand library is secondary. Club-only for preparation (entitlement
  unchanged).
- **R2. Add `context="resource"` to `ClubPlanShell`** (no kit, no deadline, no monthly meeting switch, tab-only until
  D6), so the real page reuses the shared gate, proof, print rules and account bridge. This edits shared
  infrastructure the twelve months use, additively (the default stays `'month'`); it's the next step if you approve.
- **R3. D6 (persistence)** after you review the prototype: additive `club_resource_instances` vs generalizing
  `club_resource_versions`.
- **R4. Engine fix (bug 1)** and whether the engine should prefer `school-day-prep` over `school-bag` for older
  children (today it maps the growth item to `school-bag` at any age; the resource adapts the wording either way).
- **R5. Fonts and colors for existing months** (bugs 2–3): fix centrally, per month, or leave.

**Open content questions for your review:** the child-facing wording and the parent guide's coaching copy
(`ready-for-tomorrow.ts`); "Tonight's me helps tomorrow's me." as the motto; whether the door card should be offered to
9–12-year-olds too; and the public Family Responsibility System guide's Notice · Start · Finish · Check cycle, which
expresses the same transfers and could become the shared footer language across resources.

---

# Part II — Refined direction (round 3)

## 14. Vision and the three developmental outcomes

Organized Family does two things, both through the weekly **Family Meeting**:

1. help couples see priorities, the conversations they need to have and the decisions that need their attention;
2. help families build shared habits and progressively hand age-appropriate responsibilities to their children.

Physical resources serve those outcomes. We are **not** building a printable subscription, a chore tracker or a reward
system.

**Habit, skill and ownership are different gaps.** They map onto what the existing engine already measures; no new
methodology:

| Outcome | What it means | Where the existing system already sees it | What helps |
| --- | --- | --- | --- |
| **Skill** | Knowing *how* to do it competently | MAWL Model/Assist; check-in signal **performance** ("can do the steps") | Teaching: Show it · Do it together; a Responsibility Card; a Routine Chart for several steps |
| **Habit** | Remembering and *starting* at the cue, consistently | Watch; check-in signal **consistency** ("happens at the cue without reminders") | A cue: a Habit Card or a cue where it happens |
| **Ownership** | Noticing, starting, preparing, doing **and checking** | Launch; check-in signal **ownership** ("still theirs"); the framework's Launch definition | A clear definition of done; a checkpoint for the one thing that slips; then nothing new |

MAWL remains the progression (one child, one skill). The three outcomes only name **which gap** a support works on,
so the support fits: a child who can clean their room but doesn't start needs a cue, not a lesson; a child who starts
but stops short needs a definition of done, not a routine chart.

## 15. Three offerings, one system

| Offering | Job | Access (unchanged) | Relationship |
| --- | --- | --- | --- |
| **Seasonal Family Meeting Club kits** (12) | Introduce or strengthen a lasting *family practice* at the right time of year | Club, monthly edition and mailing | A kit may **update** an existing support, add a **temporary** one or guide an **experience**. It need not add a permanent printable (§21) |
| **Just-in-time personalized resources** | Help one child or the family close a specific habit, skill or ownership gap when it matters | Preparation and recommendations: Club (`club_has_access`, unchanged) | Chosen from the need (§17), placed in the smallest format (§18), reviewed in the meeting |
| **Physical Responsibility Cards** | Teach a practical skill | Separate paid product; never sold, priced or linked from the app (code: `responsibility-cards.ts` → `pageUrl: null`) | The first answer to a **skill** gap where a card covers the skill (§22). We don't print a competing full-page instruction sheet |

Note for the owner: the repository still describes the cards as "not on sale yet" (no product page). The brief
calls them a paid product. The app only *names* a card the family may own; it never links to buy one until you
set a product page.

## 16. Ready for Tomorrow, reevaluated: right-sized supports

**Verdict.** The full-page child sheet is the right support for one situation only: a child **still learning
several related steps** (a sequence/skill gap). For the other situations it's too much paper. The same resource
definition now produces every size, from the same steps, cue, finish line, family data and records:

| Rivera situation (sample) | Gap (from) | Support | Size | Kind | Place it | Review |
| --- | --- | --- | --- | --- | --- | --- |
| **Mateo, 7**, family agreed "Do it together" | Skill (family's stage) | Responsibility Card #25 *Pack my backpack* + **Routine Chart** (3 picture steps) | 4×6 card + full sheet | Teaching, temporary | Where the bag gets packed, at eye level | Next meeting; retire the chart once the steps happen without it |
| **Sofia, 10**, family says "knows how, forgets to start" | Habit (family's answer) | **Habit Card** with its "Done when" | Quarter sheet | Ongoing | Where the bag gets packed | In two weeks: does it happen at the cue? Keep it as long as it helps |
| **Sofia**, "one thing keeps getting forgotten" (soccer things) | Ownership, one item (family's answer) | **Checkpoint Reminder**: "Soccer tomorrow? My soccer things go by my bag · Night before: Mon & Wed" | Eighth sheet | Ongoing, temporary | On the door, at the moment it's needed | Retire once it stops being forgotten |
| **Sofia**, handed over | Owned (record) | **Nothing new**; a reminder she still uses can stay | — | — | — | Every few weeks in the meeting |
| Nothing known yet | Unknown | **Coaching only**, and one question: "What's getting in the way?" | — | — | — | Ask at the next meeting |

The parent coaching guide and the ten-minute meeting remain, but the guide prints **only when the parent ticks
"Include the grown-ups' guide"** (off by default). Small cards for several children share one Letter sheet: four
Habit Cards or eight reminders per page, one straight cut each way.

Implementation (all derived, nothing duplicated): `supports` in the definition (`ready-for-tomorrow.ts`) holds only the
words that differ by size; `render.ts` adds `habitCard`, `checkpointCard`, `placeCue` and `cardSheet`; the prototype's
**6 · Right-sized supports** view lets you pick each child's situation and see the recommendation, the reasons and the
physical item at true relative scale, and print what's recommended on the fewest sheets.

## 17. Support selection: choose from the need

Implemented as a pure function, `chooseSupport()` (`src/lib/responsibility-resources/support.ts`, 10 tests).

**Where the gap comes from, in order — never invented:**
1. the family's own answer to **"What's getting in the way?"** (optional, asked only for this job, seven plain answers);
2. the development record: handed over → owned; the last check-in's signal when it was "partly" or "not yet"
   (performance → skill, consistency → habit, ownership → finish); a family-chosen Show it/Do it together → still learning;
3. otherwise **unknown → no printable**: coaching, the agreement and the question at the next meeting.
Age never decides the gap. Age only adapts wording and how many steps a sheet shows (guidance).

| The family says / the record shows | Gap | Recommend | Why the app says it |
| --- | --- | --- | --- |
| "They're still learning how to do it" / Model–Assist / performance partly | Skill | The Responsibility Card that covers the skill, Show it → Do it together; **plus** a Routine Chart only for a younger child with 3+ related steps | Cards teach the steps; a chart keeps several steps in order |
| "They know how, but forget to start" / consistency partly | Habit | Habit Card (quarter) placed where it happens | Starting at the cue is what's missing |
| "They start, but it isn't really finished" / ownership partly | Ownership | The Habit Card with "Done when" as its focus, **or update the card they have** | One card, not two |
| "Several steps get mixed up or skipped" | Sequence (skill) | Routine Chart, or update the existing one | Order and pictures |
| "One thing keeps getting forgotten" | Ownership | Checkpoint Reminder for exactly that step | Everything else already happens |
| "Several of us need to work together on it" | Coordination | Add it to the **Family Rhythm**, not a new chart | One shared system |
| "Talking it over is enough for now" | — | No printable | An agreement and practice are enough |
| Handed over | Owned | Nothing new; keep a reminder that still helps | Ownership ≠ no reminders |

Rules: never more than two physical items; an existing support is **kept or updated** before anything new is printed;
every recommendation carries its reasons, purpose (teaching / ongoing / family system), placement and review condition.
**One new individual responsibility at a time** is the default; today the engine allows up to two in progress per child
(`MAX_ACTIVE_PER_CHILD = 2`) and at most one *new* step per child per meeting — decision D8 asks whether to make it one,
with parental override.

## 18. The physical toolkit, consolidated

Nine proposed formats become **six reusable components**, all US Letter, all on the §11 tokens:

| Component | Size / per sheet | Absorbs | Purpose | Lifecycle | Status |
| --- | --- | --- | --- | --- | --- |
| **Routine Chart** | Full sheet (half-sheet variant proposed) | — | A sequence of related steps in one moment | Teaching → shrink to a Habit Card | Built (`childSheet`); August's charts are the same idea |
| **Habit Card** | Quarter, 4 per sheet | **Definition of Done Card** (its "Done when" block; `emphasis:'done'` variant) | One cue, one action, its finish | Ongoing | Built (`habitCard`) |
| **Small Reminder** | Eighth, 8 per sheet | **Checkpoint Reminder** and **Environmental Cue** (same format, two contents) | The one forgotten item at the moment; or where things live | Ongoing / temporary | Built (`checkpointCard`, `placeCue`) |
| **Family Rhythm Chart** | Full sheet | **Teamwork Station** (one moment of it on a half sheet, proposed) | Everyone's part around shared cues | Permanent family system, updated by season | Exists (March engine; Welcome Family Rhythm) |
| **Responsibility Card** | Physical 4×6 in | — | Teach a practical skill | Permanent | Exists (paid; §22) |
| **Family Habit Builder** | Full sheet | — | Set up and review a habit without the app | Ongoing, reviewed in the meeting | Exists (`HabitBuilder.astro`), Club route only; §19 |

Print rules: cells meet edge to edge so one horizontal and one vertical cut separate them; every card keeps a 0.27in
safe margin inside its cell and its color bar inside that margin; nothing on a small card is below 9.5px caps / 12px
text (7pt / 9pt) at actual size (QA-checked); empty cells stay blank paper.

### 18a. Every existing printable, mapped to the toolkit

| Existing asset | Toolkit component | Note |
| --- | --- | --- |
| Jan *Our Family Focus* (meeting companion) | Family Habit Builder (meeting) | Per-child habit ideas could hand off to Habit Cards |
| Feb *My Laundry, My Job* (guide per readiness level) | Routine Chart / teaching sheet | Overlaps cards #30 and #35 (§22) |
| Mar *Our Family Rhythm* · Welcome Family Rhythm | **Family Rhythm Chart** | Same engine and sheet |
| Mar *Spring Prep* | Seasonal project list (temporary) | Not a toolkit component; a kit experience |
| Apr *Dinner Team* (plan + roles) | Teamwork Station + one-off plan | Roles = a moment of the Family Rhythm |
| May *Our Summer Day* | Routine Chart (day rhythm), seasonal | Could be a summer *update* of the Family Rhythm |
| Jun *Snack Station* | Teamwork/Station sign (full sheet) | Permanent while the station exists |
| Jul *I'm Bored!* board | Choice board (seasonal) | Not a responsibility support |
| Aug *School Day Routines* (plan + morning + after-school) | Routine Chart ×2 + one-off plan | Evening/night-before isn't covered: Ready for Tomorrow complements it |
| Sep *Habit Cards* | **Habit Card** (2 cut-out cards) | Same component; today fixed defaults (§2d) |
| Oct *Daily Reset* (front + parent back) | Routine Chart + coaching guide | Overlaps March's after-dinner moment |
| Nov *Ownership Plan* | Family Rhythm Chart (whole jobs) | Third "who owns what" sheet (§21) |
| Dec *Christmas Mission* | Experience (temporary) | Not a toolkit component |
| Public Routine Charts, Chore Chart by Age, Family Chore Chart, Family Responsibility Chart Builder | Routine Chart / Family Rhythm Chart | Public tool style (Kalam, palettes: TOOL-OUTPUT-DESIGN.md) |
| Public 10-Minute Family Meeting Agenda | Meeting sheet | The review step of the free pathway |
| Family Responsibility System guide (Notice · Start · Finish · Check) | Methodology | The public words for the three outcomes |
| Age guides (4–5 … 10–12), Kids' Chores Without Reminders | Discover a starting skill | Show card art, not card steps |
| Club tools (habit-builder, routine-chart, chore-chart …) | Same as their public twins | Club-wrapped versions |

## 19. The standalone printable pathway (free)

| Step | What exists today (public unless noted) | Gap |
| --- | --- | --- |
| 1. Identify a habit or responsibility | Age guides; Chore Chart by Age; Mental Load Worksheet; Family Responsibility System guide | Covered |
| 2. Choose a cue | Family Chore Chart (shared moments); Routine Charts (routine types); **Family Habit Builder** (moments) — Club route only | Habit Builder isn't public |
| 3. Definition of done | Family Chore Chart ("finished when"); Family Responsibility System ("Check"); Habit Builder ("what done looks like") | Not on the public routine/chore charts |
| 4. Select and customize a support | Routine Charts, chore charts (full sheets only) | **No quarter Habit Card, no small reminders publicly**; no "which support fits" help |
| 5. Teach and practice | Family Responsibility System (six-step handover); Responsibility Cards (paid) | Covered (cards are the paid skill tool) |
| 6. Review in the Family Meeting | 10-Minute Family Meeting Agenda | No prompt to review a specific habit |
| 7. Adjust or simplify | — | Missing: "keep, update, simplify or retire" guidance |

**Proposal** (no crippling of the free path): publish the existing Family Habit Builder on the public site; let it end in
the toolkit's formats (Habit Card, Small Reminder, Routine Chart) using the same components, with the "What's getting
in the way?" choice from §17 shown as plain guidance; add a one-line review question and the keep/update/simplify/
retire rule to the public Family Meeting Agenda. Free: the method, the choice, the formats, browser storage. Paid:
automatic preparation from family data, recommendations at the right time, saved agreements and records, follow-up in
the meeting.

**Design decision (D9):** public tools follow `TOOL-OUTPUT-DESIGN.md` (Kalam headings, three palettes, owner direction
2026-10-13); Club printables use Gelasio/Montserrat and the sage family. "Consistent rendering across the public tools and
app" means choosing one for responsibility supports. Recommendation: the toolkit's components use the §11 tokens
everywhere (public and app), and the palette choice becomes an accent option on them; existing public tools keep their
style until each is revisited.

## 20. The personalized paid experience

Uses only the existing recommendation engine, development records and personalization foundation; adds no progress
system. In order: the engine finds the opportunity (one step per child) → `resourceForStep` attaches a resource when one
fits → `chooseSupport` picks the size from the gap → the preparer fills names, ages, member colors, routines, activities,
agreements → the family adjusts → placement and the meeting conversation come with it → the weekly check-in brings it
back → `sheetAdvice` suggests keep, smaller, different night or retire.

Three things stay distinct everywhere (tested): a **suggestion** (nothing stored), an **approved printable** (a print
fingerprint, never an agreement), and a **family agreement** (only through "We agreed" / `household_development_decide`).

## 21. Twelve-month curriculum audit

| Month · page | Season | Practice introduced | Lasting outcome | Format (toolkit) | Life | Introduces / reuses / updates / replaces | Cards & personal supports |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Jan · Our Family Focus | New year | The weekly Family Meeting, one shared focus | The family meets every week | Meeting companion + Words of the Week | Temporary page, permanent practice | **Introduces** the meeting | Per-child habit ideas → Habit Cards |
| Feb · My Laundry, My Job | Winter (registry theme "Better Together" differs) | Caring for your own clothes | Kids own their laundry parts | Teaching guide per readiness level | Evolving (levels) | Introduces | Cards #30, #35 cover parts: risk of duplicating the paid cards; Checkpoint for laundry day |
| Mar · Our Family Rhythm (+ Spring Prep) | Spring | Shared daily moments, everyone's part | A family rhythm | **Family Rhythm Chart** + seasonal project | Permanent + temporary | **Duplicates** the Welcome Family Rhythm every member already has (same engine) → should **update** it | Habit Cards for a child's "new habit" row |
| Apr · Dinner Team | Spring | Shared meal ownership | Regular family dinner roles | Teamwork Station + one-off dinner plan | Evolving | Introduces | Cards #33, #34, #36 |
| May · Our Summer Day | Summer transition | A day rhythm without school | Kids check the plan, not Mom | Routine Chart (day) | Seasonal | Could **update** the Family Rhythm for summer | — |
| Jun · Snack Station | Summer | Food independence | Kids make approved snacks | Station sign | Permanent while the station exists | Introduces | Skill `snack` has no card (gap) |
| Jul · I'm Bored! | Summer | Initiative, independent play | Kids start their own activity | Choice board | Seasonal | Introduces | Skill `independent-play`, no card |
| Aug · School Day Routines | School start | Morning and after-school routines | School-day routines | Routine Chart ×2 + plan | Evolving (each school year) | Introduces; **updated** yearly | Cards #25, #27; Ready for Tomorrow (evening) complements |
| Sep · Habit Cards | Fall | Habit formation: cue → action | Habits that need no reminder | **Habit Card** | Ongoing | Overlaps August (school-day habits); should **reuse** the Habit Card component | Personalized from the habit library (today fixed defaults) |
| Oct · Daily Reset | Fall, pre-holiday | Caring for shared spaces daily | A daily reset at a cue | Routine Chart + coaching back | Ongoing | Overlaps March's after-dinner moment → could be a **moment added to** the Family Rhythm | Cards #29, #30, #32, #38 |
| Nov · Ownership Plan | Thanksgiving | Whole-job ownership, adults included | Everyone owns a whole job | Ownership chart | Permanent | **Third** "who owns what" sheet (Welcome, March, November) → should **update** the Family Rhythm | Any card for a child's whole job |
| Dec · Christmas Mission | Advent | Generosity and service | Kids lead kindness | Experience + cards to send | Temporary | Introduces | — |

The brief's practices are all present (meetings Jan, rhythms Mar, teamwork Apr, initiative Jul, habit formation Sep,
transitions May/Aug, generosity Dec, independence Feb/Jun). The issue isn't coverage; it's **accumulation**.

**What a home holds after a year today**, if every kit is printed: about 19–20 sheets (Welcome rhythm 1, Jan 1, Feb 1–2,
Mar 2, Apr 2, May 1, Jun 1, Jul 1, Aug 3, Sep 1, Oct 2, Nov 1, Dec 2), including **six overlapping coordination sheets**
(Welcome rhythm, March rhythm, April dinner roles, August routines, October reset, November ownership).

**What it should hold:** one Family Rhythm Chart, updated each season; one or two Routine Charts per child (school
morning, after school; evening if needed); two to four Habit Cards and a few small reminders where things happen; a
station or two (snacks, laundry); the Responsibility Cards in use; the Family Meeting on the calendar. Proposal (needs
your approval; no page changes now): label each kit temporary / evolving / permanent; let March, October and November
**update the living Family Rhythm** instead of adding new ownership sheets; let September use the shared Habit Card.

## 22. Responsibility Cards × the 43-skill library

Repository knowledge: the 4×6 deck's 21 illustrations (#22–#42) and 16 site titles. **The cards' steps are not in the
repository** (by rule), so this audit shows *coverage*, not whether each card teaches its skill *adequately*: that needs
the card print files (D10). **19 of 43 skills have a card**; #26 (hair) has no skill in the library; #42 (pencil art) has
no recorded purpose.

| Skill id | Skill | Category | Typical from | Card | Resource |
| --- | --- | --- | --- | --- | --- |
| `toys` | Put toys away | personal-space | 2 | #29 Put my toys away | — |
| `hamper` | Put dirty clothes in the hamper | self-care | 2 | — | — |
| `bed-help` | Make my bed together | self-care | 4 | — | — |
| `bed` | Make my bed | self-care | 6 | #28 Make my bed | — |
| `floor` | Tidy my bedroom floor | personal-space | 6 | — | — |
| `room` | Reset my bedroom | personal-space | 11 | — | — |
| `table` | Set the table | meals | 4 | #33 Set the table | — |
| `dishes` | Clear my dishes | meals | 4 | #34 Clear the table | — |
| `counters` | Wipe kitchen counters | meals | 7 | #36 Wipe the counters | — |
| `dishwasher` | Unload safe dishwasher items | meals | 8 | — | — |
| `kitchen` | Own the kitchen reset after dinner | home-care | 14 | — | — |
| `pet` | Feed pets with adult checks | caring | 5 | #41 Feed the pet with help | — |
| `pet-care` | Care for a pet responsibly | caring | 12 | — | — |
| `shared` | Put away shared-space items | home-care | 5 | #38 Put things back | — |
| `sort` | Sort clean laundry | laundry | 3 | #35 Help with laundry | — |
| `fold` | Fold and put away my clothes | laundry | 7 | #30 Put my clothes away | — |
| `load` | Do a laundry load with supervision | laundry | 11 | — | — |
| `own-laundry` | Manage my laundry start to finish | laundry | 14 | — | — |
| `dust` | Dust bedroom furniture | home-care | 6 | — | — |
| `vacuum` | Vacuum my bedroom | home-care | 8 | — | — |
| `trash-small` | Empty small trash bins | home-care | 6 | — | — |
| `trash` | Take out household trash | home-care | 10 | #37 Take out the trash | — |
| `bath-sink` | Wipe bathroom sink | home-care | 7 | #40 Clean the bathroom sink | — |
| `bath` | Clean an assigned bathroom | home-care | 11 | — | — |
| `sweep` | Sweep kitchen floor | home-care | 7 | #32 Sweep my floor | — |
| `dinner-help` | Help prepare family dinner | meals | 7 | — | — |
| `dinner` | Prepare one family meal | meals | 14 | — | — |
| `plants` | Water plants | caring | 4 | — | — |
| `outdoor` | Put away outdoor toys | personal-space | 5 | — | — |
| `yard` | Tidy an assigned outdoor area | home-care | 12 | — | — |
| `school-bag` | Pack my backpack | school-prep | 6 | #25 Pack my backpack | ready-for-tomorrow |
| `school-day-prep` | Manage tomorrow's school things | school-prep | 10 | #27 Manage my school things | ready-for-tomorrow |
| `after-school` | Unpack backpack and lunchbox | routines | 6 | — | — |
| `teeth` | Brush my teeth | self-care | 4 | #22 Brush my teeth | — |
| `dressed` | Get dressed | self-care | 4 | #23 Get dressed | — |
| `snack` | Prepare an approved snack | food-independence | 7 | — | — |
| `independent-play` | Choose and start an activity | initiative | 6 | — | — |
| `family-meeting` | Participate in our weekly family meeting | family-team | 4 | — | — |
| `morning-rhythm` | Own one morning routine step | routines | 5 | — | — |
| `evening-rhythm` | Own one evening routine step | routines | 5 | — | — |
| `hands` | Wash my hands | self-care | 4 | #24 Wash my hands | — |
| `desk` | Tidy my desk | personal-space | 6 | #31 Keep my desk organized | — |
| `entryway` | Tidy the entryway | home-care | 6 | #39 Tidy the entryway | — |

**Rules:** for a skill gap with a card, recommend the card (named, never sold or linked from the app) and do **not**
print a competing instruction sheet; add a Routine Chart only for a younger child with several related steps; for a
habit or ownership gap the card stays the teaching reference and the small supports do the reminding. Skills without a
card are taught by coaching (and, where it already exists, a Club teaching guide like February's).

## 23. Preventing printable clutter

Principles (each enforced where code exists):

1. **Smallest effective support** — `chooseSupport` prefers coaching, then the smallest format; never more than two items.
2. **Place it where it happens** — every recommendation carries a placement.
3. **Combine into existing routines** — coordination goes into the Family Rhythm, not a new chart.
4. **Update or replace, don't accumulate** — an existing support is kept or updated first (`existing` → keep/update).
5. **One new individual responsibility at a time** — engine default (D8 to tighten), parental override.
6. **Know what kind it is** — teaching (temporary), ongoing habit support, or permanent family system.
7. **Review it** — every support has a review condition, brought back by the weekly check-in, not daily tracking.
8. **Simplify or retire** — `sheetAdvice`: keep, smaller, different night, retire. Retiring a support is never required:
   ownership means not needing to be told, and a child may keep a reminder they find useful.

## 24. Highest-value gaps and the next three resources

Gaps, in value order: (1) the **habit gap** has no general support outside September's fixed cards; (2) **room and
belongings** is the most common growth wish (`tidy-room`, `own-belongings`) with four cards (#28, #29, #30, #32) but no
habit support; (3) **coordination** sheets accumulate instead of updating one rhythm; (4) the **free pathway** lacks a
public habit builder and the small formats.

**Next three (no dozens):**

1. **Room Reset** — the brief's "Andrew's Room Reset": a quarter-sheet Habit Card (cue: after breakfast; hamper, things
   home, bed, floor; done when; placed in the child's room) from skills `hamper`, `toys`, `bed`, `floor` → `room`; points
   to cards #28/#29/#30/#32 for the skill gap; Routine Chart only for a younger child learning the steps. Uses the
   components built now; mostly content.
2. **After-Dinner Kitchen Team** — a Teamwork Station (half sheet) as one moment of the Family Rhythm: skills `table`,
   `dishes`, `counters`, `kitchen`; cards #33/#34/#36; it **updates** the family's rhythm rather than adding a chart.
   Needs the half-sheet layout (new) on the March engine (existing).
3. **Public Family Habit Builder** — the existing builder on the public site, ending in the toolkit formats and the
   support guidance (§19). Not a new resource: the free pathway's backbone.

## 25. Decisions and blockers (round 3)

Still open from §13: engine re-suggests a foundation after its successor launched (bug 1); V21 recolors Club printables
(bug 2); fallback fonts on existing printables (bug 3); R1–R5; D6 (persistence, deferred).

New:
- **D7 — Card product status.** The code says "not on sale yet"; the brief says paid product. Confirm, and provide the
  card print files so card adequacy can be audited (D10).
- **D8 — One new individual responsibility at a time:** lower `MAX_ACTIVE_PER_CHILD` from 2 to 1 (engine change, live
  meeting) with parental override?
- **D9 — One design language for responsibility supports** on public tools and in the app (§19).
- **D10 — Card adequacy audit** needs the deck's print files (steps), kept out of the repository's public paths.
- **D11 — Curriculum consolidation** (§21): March/October/November update the living Family Rhythm; September reuses
  the Habit Card; each kit labeled temporary/evolving/permanent. Changes approved monthly pages, so only on your go.
- **D12 — The "What's getting in the way?" question** in the weekly meeting (one optional question per job, stored on
  the existing development record's note or a new field: a schema question if stored).

### 25a. Verification (round 3)

`tests/responsibility-resources.test.ts` **33/33** (10 new: support selection, card crosswalk). Browser QA
(`node scripts/e2e/responsibility-lab-qa.mjs`): all checks pass, including the two new views at 390/768/1440, Habit
Card, reminder and routine sheets fitting one Letter page with exactly one PDF page each in Chromium, bundled faces,
no edit marks in print, and **no text on a small card below 9.5px**. Clicked through the four Rivera scenarios.
Safari/WebKit still not tested (not installed here).

---

# Part III — Round 4: the engine that steps back

## 26. The six formats, locked

| Format | In the child's or family's words | Size | Per Letter sheet | Built from |
| --- | --- | --- | --- | --- |
| **Responsibility Card** | Teach me how. | Physical 4 × 6 in | — | Existing paid deck (status and print files unconfirmed; never quoted, never sold from the app) |
| **Routine Chart** | Help me remember the sequence. | Full sheet | 1 | `childSheet` |
| **Habit Card** | Help me do it independently. | Quarter sheet | 4 | `habitCard` (its "Done when" absorbs the Definition of Done card) |
| **Checkpoint or Environmental Cue** | Help me remember one thing. | Eighth sheet | 8 | `checkpointCard`, `placeCue` |
| **Family Rhythm Chart** | Help us work together. | Full sheet, or a half-sheet view of one moment | 1 / 2 | the March/Welcome engine; `teamSheet` |
| **Family Habit Builder** | Help us establish or repair a habit. | Full sheet | 1 | `builderSheet`, the public builder |

`FORMATS` (types.ts) is the single list; a test fails if a seventh appears. They are not stages: a child can skip one,
go back to one, or keep a cue for good (scenario "Mateo keeps one cue for good").

## 27. The resource intelligence layer

Every resource now carries `intel: ResourceIntel` (types.ts), extending the existing definition rather than a parallel
system. Child-facing words (steps, habit action), parent teaching (guide ladder) and the definition of done stay in the
resource's own fields; `intel` says how and when to use them:

| Field | What the engine uses it for |
| --- | --- |
| `problem` | The recurring problem in a parent's words: matching, the public builder's first step |
| `responsibilities` | Crosswalk ids (`growth:`, `category:`, `rhythm:`): eligibility, "already theirs", duplicates |
| `gaps` | For each gap (`skill`, `sequence`, `habit`, `finish`, `one-thing`, `environment`, `coordination`): the format and what it does |
| `prerequisites`, `development` | What to keep in mind; age informs, never decides |
| `triggers`, `environment` | Natural cues; setups that make it easier (environment gaps aren't motivation problems) |
| `placement` | Per format; parent-facing only (moved off the child's card) |
| `evidence.working`, `evidence.adjust` | What families already see; shown at review |
| `reduce`, `retire` | When less help is enough; offered, never required |
| `compatible`, `conflicts` | Cards, months, rhythm jobs it works with; what it would duplicate and what to update instead |
| `question` | The one natural question (progressive disclosure) |

The validator (`resourceProblems`) now also checks intel completeness, valid card/month/rhythm references, a two-or-three
answer question that names the child, and that a Habit Card's action and "Done when" don't repeat each other.

## 28. Choosing the support (updated)

Seven gaps, distinct by design: *doesn't know how* (skill), *several steps get mixed up* (sequence), *knows how, doesn't
start* (habit), *starts, doesn't finish well* (finish), *one thing is forgotten* (one-thing), *no easy place or setup*
(environment, new), *several people's parts must fit* (coordination). None is treated as motivation or compliance.
Formats and placement come from each resource's `intel`. Unknown gap → no printable.

## 29. Adaptive support rules (`adapt.ts → decide`, 11 tests)

Before recommending anything it weighs: the agreement (development record), what the child owns (Launch), supports in
place and whether answers say they work, a pause, a schedule change, the child's other focus, and doing nothing.

| Situation | Decision | Meeting | Today |
| --- | --- | --- | --- |
| Family paused | Nothing new, no questions; supports stay | — | — |
| Owned, no new evidence | Nothing | — | — |
| Owned, "partly/not yet" after handover (or after a schedule change the family reported) | **Revisit as an offer**: a small support, a new moment, or step back; stays theirs | One line | — |
| No answer this week | Keep: silence isn't evidence | — | The cue line |
| One hard week, or mixed weeks | Keep: one hard week isn't a pattern | — | The cue line |
| Two consecutive hard weeks, support up ≥ 2 weeks | Adjust: smallest change first (moment, place, fewer steps, step back); a different support only if the gap differs | One line | The cue line |
| Adults disagree | Hold; talk about what each saw | One line | The cue line |
| Two good weeks with a Routine Chart | Offer to swap it for a Habit Card, or keep it | One line | The cue line |
| Two good weeks while they lead | Mention handing over once per streak; the family decides | One line (once) | The cue line |
| No support yet, gap unknown, hard week | Ask the one question (skippable) | The question | The cue line |
| Child already has a focus | Wait (one focus by default); the family can ask for more | — | The cue line |

Never: a new responsibility because time passed (tested with eight silent weeks); replacing a working support; reading
silence as struggle; re-suggesting an owned responsibility without new evidence (engine fix §36); acting without the
family accepting (every print is an offer; "Not this suggestion" declines it).

## 30. Fewer questions for parents

The internal categories stay internal. A parent sees at most **one natural question per responsibility, only when a
decision depends on it**, authored per resource and skippable: *"Is Andrew forgetting to tidy the room, or still learning
what a tidy room looks like?"* Existing context is used first (agreement stage, check-in signals, profile). A skipped
question stores nothing and nothing is guessed. The full category list appears only in the free builder, where there is
no family context to use.

## 31. Room Reset (Andrew, 8)

Definition `src/data/responsibility-resources/room-reset.ts`; prototype view **8 · Room Reset**; prototype Parker family
(`lab-families.ts`: Jen, Andrew 8, Lily 5; wish: tidy room; priority: tidying).

| Andrew's problem | Support | Why |
| --- | --- | --- |
| Doesn't know how | Card #29 (the first covering card; #28 and #30 also apply) + picture Routine Chart (4 steps) | Teach it; keep the order |
| Knows how, forgets to start | Habit Card in his room | Starting at the cue is what's missing |
| Starts, doesn't finish | The same card, "Done when" as its focus (or update the one he has) | One card, not two |
| Always forgets the hamper | Checkpoint: "Before I leave my room: Dirty clothes in the hamper." | Everything else happens |
| Does it independently | Nothing new; the card can stay | Owning ≠ no reminders |
| (Things have no home) | Set it up first, then Environmental Cues | A setup problem, not motivation |

Definition of done, concrete and child-checkable: **"I can walk to my bed without stepping on anything."** The Habit
Card's action ("Hamper. Toys home. Covers up. Floor.") and its "Done when" complement each other. Cards are named by the
titles in the repository; their contents are never quoted (their availability is unconfirmed, §38).

## 32. After-Dinner Kitchen Team

Definition `kitchen-team.ts`; logic `team.ts`; prototype view **9 · Kitchen Team**. It is a proposal applied to the
family's **existing** Family Rhythm state (the March/Welcome engine's `RhythmState`) with the engine's own `saveRow`, so
the engine's age, adult-job, pet and duplicate rules apply. Rivera: keeps Elena (clear the table), Luis (dishwasher),
Sofia (pets); adds Mateo (wipe the counters) and Ana (sweep under the table). Each part has its own "Done when" from the
job library; the moment's finish line is everyone's together; the cue is shared: *dinner finishes*. Accepting updates the
one rhythm (tested: one After Dinner moment, a second proposal adds nothing); the **half sheet** is a view of that moment,
two per Letter page, so a reprint replaces the old one.

## 33. Seasonal curriculum, consolidated (approved in principle; live months unchanged)

| Month | Distinct purpose (kept) | Where its work lands |
| --- | --- | --- |
| Jan · Family Focus | The weekly Family Meeting | The meeting (habit ideas hand off to Habit Cards) |
| Feb · Laundry | Caring for your own clothes | Routine Chart by readiness; cards #30/#35 for skill gaps |
| **Mar · Family Rhythm** | Shared moments, everyone's part | **Contributes to the one living rhythm** (same sheet as Welcome); adds the season's new habit row |
| Apr · Dinner Team | Making a meal together | Roles; the after-dinner part is the Kitchen Team moment |
| May · Summer Day | A day without school | Seasonal day rhythm |
| Jun · Snack Station | Food independence | Station sign |
| Jul · I'm Bored | Starting your own activity | Choice board |
| Aug · School Routines | Mornings and afternoons | Routine Charts, updated each school year |
| **Sep · Habit Cards** | Habit formation | **The shared Habit Card component**, prepared from the habit library instead of fixed defaults |
| **Oct · Daily Reset** | Caring for shared spaces | **A moment on the living rhythm** with its picture jobs; its parent back stays as the coaching guide |
| **Nov · Ownership Plan** | Whole jobs, adults included | **Whole jobs join the living rhythm** with owners and finishes; no separate chart |
| Dec · Christmas Mission | Generosity | An experience |

Result: four overlapping coordination sheets (Welcome, March, October, November) become one living Family Rhythm plus
half-sheet views where useful. Prototype view **11 · Through the year** shows the mapping; view 9 shows a kit updating the
rhythm in place. Replacing the live March, September, October and November pages remains a separate approval (§40).

## 34. Eight weeks (`simulate.ts`, `scenarios.ts`; view 10)

Seven scenarios, each with honest starting answers: a slow start and a silent week (Andrew becomes independent); a good
week that doesn't last, a late answer revealing a setup problem, and two adults disagreeing (Andrew keeps struggling); a
cue kept after the handover with months of silence (Mateo); two children with different supports for the same job,
including an off week after it seemed settled; a three-week pause with hard weeks either side; an owned job that gets
harder after a schedule change; and a family that needs nothing new for eight weeks. Every week shows the Family Meeting,
Today, what's printed, what stays up and what comes down. Each answer and event is editable (Usually / Sometimes / Rarely /
No answer; hand over, step back, pause, resume, schedule changed, we see it differently, not this suggestion, asked for
help), and the question, when asked, can be answered or skipped. Quiet weeks say: "Nothing new. That's the system
working." Tests assert the outcomes, including that eight silent weeks print nothing.

## 35. The public Family Habit Builder (`/family-habit-builder`, noindex)

Eight steps on one page, no account, browser storage only: (1) what keeps happening and who it's for (name stays on the
device; age only changes wording); (2) what's getting in the way (including "I'm not sure yet"); (3) the smallest next
step, with why, placement, setup and an override among the formats; (4) a natural cue; (5) what finished looks like;
(6) the support, previewed and printed several to a sheet; (7) how to teach it (Show it · Do it together · Let them lead ·
Hand it over, what to say, what to skip); (8) when to review, signs it's working or needs adjusting, when less is enough,
and a one-page **Family Habit Builder** plan to print. Problems come from the authored resources (Room Reset, Ready for
Tomorrow), the shared-job path (Kitchen Team → the free Family Chore Chart, since a shared job belongs on a rhythm), the
existing Habit Builder's areas (getting out the door, putting things away, bedtime) and "something else" in the family's
words, via `genericResource` (same preparer, selection and formats). It mentions the Responsibility Cards only as
optional and never links to buy them. The Club's existing `/club/tools/habit-builder` is unchanged.

## 36. Defects resolved

| Defect | Fix | Verified (Chromium) |
| --- | --- | --- |
| Engine re-suggested a foundation after its successor was handed over | `engine.ts`: `successorsOf()`; a skill whose later skill the child owns or is working on is never suggested (transitive: own laundry blocks sort, fold, load). The family can still start it themselves | New engine test; resource layer also suppresses |
| V21 forced Club printables to black | `v21.css`: the black rule skips `[data-plan-sheet]` and `[data-meeting-sheet]` and their contents | October title `rgb(80,98,85)` in `/app/club/october`, same as its public preview; March names keep their ink |
| Club printables in fallback fonts | `ClubPrintStyles.astro` (on every plan page): `@font-face` for the names the sheets use, `local()` first then the bundled Gelasio/Montserrat files; plan sheets use the site's print faces instead of the app's Figtree | October renders Gelasio + Montserrat (was Liberation Serif/Sans); January Gelasio |
| Pinterest test (investigated, not changed) | `fa56211` on `main` added the 2027 family schedule calendar to the feed with three images that were never committed: `public/images/pinterest/catalog/family-schedule-2027-{cover,photo-2,photo-3}.jpg` | Needs the real product photos added; nothing invented |

These two CSS changes alter how the twelve live monthly pages look **inside the app** (back to their approved colors and
faces). Content, generators, storage and approvals are untouched.

## 37. Persistence (designed, not migrated)

Draft: `docs/product/responsibility-resources-schema-draft.sql` (deliberately outside `supabase/migrations/`). Additive
only, on the live `household_development`: the family's answer to the question (`gap`, also as an `answer` history
event; a skip stores nothing); `household_supports` (supports in place: resource, version, format, state, fingerprint,
approval, placed, in-use/retired/replaced, reason; D6); `household_development_context` (pause, resume, schedule change).
Outcomes stay the existing check-ins: no new progress vocabulary. Writes through security-definer functions with the
Club check; reads for any adult, so a lapsed membership keeps its supports.

## 38. What I could not verify

- **Safari/WebKit**: not installed here. All print checks are Chromium only (one Letter page per sheet everywhere). The
  print CSS uses the Club's WebKit padding; a real Safari and iPhone print pass is needed.
- **Responsibility Cards**: product status and print files unconfirmed. Only titles and illustrations are used.
- VoiceOver; the iOS app bundle; production rendering of the two CSS fixes (verified in the dev build only).
- `scripts/e2e/responsibility-lab-qa.mjs` runs against a dev server; `npm run verify` (full build + site check) was not
  run for this round.

## 39. Verification (round 4)

- `tests/responsibility-resources.test.ts`: **60** (27 new: six formats, Room Reset's five problems, every adaptive rule,
  all seven scenarios, Kitchen Team rhythm updates and safety); `tests/family-development-engine.test.ts` with the new
  successor test; full suite: 1796+ passing, 1 failing (Pinterest, §36). `astro check`/`tsc`: clean for the new code.
- Browser QA: all 11 lab views and the public builder at 390/768/1440 (no overflow, no errors); every print set
  (Ready for Tomorrow, Habit Cards, reminders, Room Reset cards and chart, Kitchen half sheets, the builder's card) fits
  and prints one Letter page per sheet in Chromium, in the bundled faces, with no edit marks and nothing on a small card
  under 9.5px.

## 40. Decisions for you

1. **Replace the live March, September, October and November pages** with the consolidated experience (§33)? Production
   (read-only, 2026-11-30): saved member versions exist for January 2027 only (2); none for March, September, October
   or November, so consolidating those four would affect no saved member work today.
2. **Persistence (D6/D13)**: approve the draft schema (§37) for a reviewed migration.
3. **Responsibility Cards**: confirm product status and share the print files so the "teach me how" step can say which
   card adequately teaches which skill.
4. **The two CSS fixes** (§36) change the live app's rendering of printables back to their approved colors and faces: approve
   to merge.
5. **Public builder**: make `/family-habit-builder` indexable and linked from the free tools, and add its route (and
   `/family-chore-chart`) to `routes.ts`, which requires an approved rebuild of the dashboard functions (the
   support-request function inlines the routes object).
6. **Pinterest**: add the three 2027 schedule-calendar product photos.
7. **One-focus default**: the engine still allows two in progress per child (`MAX_ACTIVE_PER_CHILD = 2`); the adaptive
   layer now defaults to one new support at a time with a family override. Lower the engine constant too?
8. **Prototype families**: the Parker family is prototype-only. Add it to the Club samples for previews?

---

# Part IV — Round 5: complete, consolidate, prepare for review

Round 5 finishes the first resource release and prepares it for individual review, without expanding the library. A
separate agent is building the coordination intelligence on `claude/dreamy-mendel-vhttkn`; its latest report
(`docs/intelligence/PHASE_B4_REVIEW.md`, 2026-11-29) was read for architectural awareness only. Nothing on that branch was
changed, and nothing here duplicates its engine, evaluation, memory, prioritization or notifications.

## 41. Completed resource inventory (first release)

| Resource | Format(s) | Who for | Source of truth | Printed as | Status |
| --- | --- | --- | --- | --- | --- |
| Ready for Tomorrow | Routine Chart → Habit Card → reminders | A child, after dinner | `src/data/responsibility-resources/ready-for-tomorrow.ts` (v2) | Full sheet; quarter cards; eighth checkpoint and place cues | Complete; reference resource |
| Room Reset | Habit Card (default for Andrew), Routine Chart, reminders | A child's own room | `room-reset.ts` | Quarter Habit Cards; eighth hamper checkpoint and place cues; full chart | Complete |
| After-Dinner Kitchen Team | Family Rhythm (a moment) | Everyone, adults included | `kitchen-team.ts` → the living Family Rhythm | Half sheet, a view of one moment | Complete |
| Family Habit Builder (public) | Habit Builder, then whichever format the answer calls for | Any family, no account | `builder.ts`, `/family-habit-builder` (noindex) | One-page habit plan; the chosen support | Complete; release candidate |
| Seasonal: March, October | Family Rhythm moments | Everyone | `seasonal-kits.ts` → the living rhythm | Updated rhythm sheet + optional half sheet | Prototype (live pages unchanged) |
| Seasonal: September | Habit Card (shared component) | Children with a habit on the rhythm | `seasonal.ts` | Quarter cards | Prototype |
| Seasonal: November | Whole jobs (agreements) | Everyone with a whole job | November's own engine (`generateOwnership`) | Half sheet, a view | Prototype |
| Responsibility Cards (#22–#42) | Teach me how | — | Titles and illustrations only | Not printed by this system | **Content unavailable**; never quoted |

**Change from §33:** November's whole jobs are shown as a half-sheet view of the family's agreements, not added as rows
to the Family Rhythm: whole jobs are weekly or as-needed, and the rhythm holds daily moments.

All six formats are locked (§26) and every resource carries complete intelligence metadata, checked by
`resourceProblems` in tests. The library was deliberately not expanded: Room Reset and Kitchen Team were the two the
round-3 gap analysis justified, and the seasonal kits reuse them rather than adding resources.

**Printed review (each at actual size, two-child Rivera and Parker samples, Chromium PDFs):**

- *Clarity*: one cue, one action, one observable finish on every child-facing piece; the finish is a test the child can
  run ("I can walk to my bed without stepping on anything").
- *Developmental fit*: wording by age band; the youngest get pictures and three steps; adult and teen-only jobs stay
  with adults (the rhythm engine's own rules).
- *Usability*: one Letter page per sheet everywhere; nothing on a small card under 9.5px; a half sheet is cut along a
  marked line; edit marks never print.
- *Consistency*: shared Habit Card and team-sheet components; bundled print faces; one color per person, matched across
  every sheet.
- *Fixes made in this pass*: label, step-number, rung-number, motto and footer colors raised to at least 4.5:1 (the label
  token claimed 4.5:1 but measured 3.7:1); footer caps 9px → 9.5px; September prints the card and its finish-line twin
  instead of one card on an empty sheet; the backpack habit gets the backpack icon; spacing under "When" on the habit plan.
- *Establish → own*: each resource's guide and meeting cover establishing and teaching; the eight-week rules cover
  practice, review, adjustment and handover; §44 shows the system retiring what's no longer needed.

## 42. Release readiness

| Release candidate | Ready for review? | What a reviewer looks at | Holds before shipping |
| --- | --- | --- | --- |
| RC1 · Public Family Habit Builder | **Yes** | `/family-habit-builder`: eight steps, the one natural question, the printed plan and support | Indexing and linking (§40 item 5); real Safari print |
| RC2 · Consolidated seasonal resources | **Yes, as a prototype** | Lab view 11 (step through Welcome → November; "Not this month") | Owner approval to replace live March/Sep/Oct/Nov (§40 item 1); live pages untouched |
| RC3 · Shared printable components | **Yes** | `render.ts`: Habit Card, checkpoint, place cue, team sheet, whole-jobs sheet, habit plan, multi-up sheets | Safari; the Responsibility Card link once content is confirmed |
| RC4 · Printable font and color fixes | **Yes** | `v21.css`, `ClubPrintStyles.astro`, `responsibility-print.css`; the 12-month regression (§49) | Approval to merge (§40 item 4): changes live printable rendering back to approved colors and faces |
| RC5 · Resource metadata and selection rules | **Yes** | `types.ts`, `support.ts`, `adapt.ts`, `simulate.ts`; 81 tests | None beyond review |
| RC6 · Development intelligence interface | **Yes, as a contract** | `interface.ts` and §43 | Integration with the shared attention layer (§46–§47) |
| RC7 · Reviewed persistence proposal | **Yes, as a draft** | `responsibility-resources-schema-draft.sql` and §45 | Coordination items C1–C4; a reviewed migration (never applied here) |

Not ready for families: anything that depends on persistence (supports in place, the answer to the question, pause
across devices), and anything that would replace a live month.

## 43. The development intelligence interface (`src/lib/responsibility-resources/interface.ts`, v1)

One pure function, `developmentCandidates(snapshot) → DevelopmentCandidate[]`. It **proposes**; it never decides what to
show, when, or whether to notify. A later shared attention layer weighs these candidates against coordination
candidates.

**Inputs (`DevelopmentSnapshot`), all read, none owned here except where marked:**

| Input | Owner | Notes |
| --- | --- | --- |
| `household`, `profile` | Club profile | Members, ages, preferences, the family page answers |
| `records` (`household_development`) | **Development (this layer)** | Agreements, stage, status, check-ins, history; `null` = not loaded → returns `[]`, never guesses |
| `supports` (`SupportInPlace[]`) | **Development** (`household_supports`, draft) | What is up at home, by member and resource |
| `answers` (gap per record) | **Development** (`household_development.gap`, draft) | The family's answer to the one natural question; never inferred |
| `context.paused`, `context.changedOn` | **Shared attention layer** (C2) | Pause and schedule change are household-wide; this layer only reads them |
| `today` | Caller | A date; the function is otherwise time-free |

**Output (`DevelopmentCandidate`), one per child focus or opportunity:**

| Question asked of the engine | Field |
| --- | --- |
| What developmental opportunity exists? | `kind` (`opportunity`, `check-in`, `support`, `revisit`, `retire`, `none`), `opportunity`, `skillId`, `resourceId` |
| What evidence supports it? | `evidence[]`: `{source, ref, text, at}` from family wishes, the profile, agreements, check-ins, answers, supports, context or the engine; every item names its row |
| What is the child's current independence? | `independence`: stage (Show it · Do it together · Let them lead · Hand it over), follow state, label |
| What appears to be in the way? | `gap`: kind and basis (the family's answer, or "not asked") |
| What is the smallest useful intervention? | `intervention`: action, supports, what to print and what it replaces, placement, one-time setup, the question to ask, why; `agree-first` and nothing printed for a new opportunity |
| What support already exists? | `existing` |
| When should progress be reviewed? | `review.when` (`next-meeting`, `in-two-weeks`, `only-if-something-changes`) and the question |
| When should support be reduced or retired? | `reduce`, `retire` (from the resource's metadata and the adaptive rules) |
| Would no intervention be better? | `noInterventionPreferred` (true when the child owns it, the family paused, a focus is already in progress, or nothing changed) |

Plus, for the shared layer: `needKey` (`development:<memberId>:<skillId>`, stable for the candidate's whole life),
`covers[]` (the skills, rhythm jobs and categories the focus already covers, so a coordination suggestion inside that
family of needs is suppressed: their defect 3), `surfaceHint` (`family-meeting` or `none`, a hint, never a decision) and
`suppressed` (why, when the candidate exists but should stay quiet).

**What it guarantees (8 tests):** records it can't read → no candidates; a family pause → no opportunities and
everything suppressed; an opportunity prints nothing until agreed and keeps a stable `needKey`; a working support →
`noInterventionPreferred`, nothing surfaced; an owned skill → suppressed, reviewed only if something changes, with its
foundations in `covers`; the family's answer drives the gap and the smallest intervention; no notification, timing or
ranking fields; deterministic. One new focus per child by default (family override) comes from the adaptive rules
(`wait-focus`, §29) the interface calls.

**What it must not do:** choose a surface or time, send a notification, rank itself against rides and events, or write
anything. Development is not urgent; the shared layer may hold it for the Family Meeting indefinitely.

## 44. Developmental validation (eight weeks, extended only where needed)

Two scenarios were added to the round-4 seven (nine in all), and `outcomes()` now measures each run:

- **capacity**: Andrew with a room focus and a bag focus, a request in week 4 → the second new support waits; no
  capacity violation.
- **retire**: Lily declines a suggestion in week 3, is handed the routine in week 6 → the Routine Chart is offered for
  retirement within a week of handover (`reduce`, `replaces: ['routine-chart']`, nothing printed).

| Measure | Result across all nine |
| --- | --- |
| Parental involvement (what a parent sees, first three weeks → last three) | Down where the child succeeds (gradual −0.33, cue −0.33, two −0.33, retire −1); **up** where the child struggles (+0.33), as it should be |
| Working supports removed | 0 |
| Unneeded supports retired | Offered after handover; never automatic |
| Most printables up per child | ≤ 2 (Responsibility Cards excluded) |
| Pause or capacity rules broken | 0 |
| Silence | Quiet scenario: 8 of 8 weeks quiet; the Today line fades once the child leads |
| Printables accumulating | None: ≤ 3 prints per run, each replacing or retiring an earlier one |

Coordination experiments (rides, events, agendas) were not duplicated; they belong to the other branch.

## 45. Shared state with the coordination intelligence

Compared: this layer's live `household_development` and draft schema (§37, revised) with that branch's migration
`20261216000000_household_intelligence_engine.sql` (not applied anywhere) and `INTELLIGENCE_ARCHITECTURE.md`.

| State | Development layer | Coordination layer | Proposal |
| --- | --- | --- | --- |
| **Agreements** about a child's development (focus, stage, status) | `household_development` (+ events), **authoritative** | Would observe via `development_decided` signals | One writer: development. Signals are copies for learning, never read back as truth |
| **Agreements** about household jobs (rhythm parts, whole jobs) | Read (rhythm state, `club_responsibilities`) | `agreement_saved/changed/removed` signals; memory `responsibility` | Existing Club tables stay authoritative for both; neither creates a parallel list |
| **Ownership** (who owns a skill or job) | `launched` status on the record; rhythm/November owners | `household_memory` category `responsibility` (observed) | Memory may record *observed* ownership but must defer to the record or agreement; never assert "owns" from history alone |
| **Memory** | None. The record and its events are the history | `household_memory` (+ evidence) | Development keeps no memory table. Memory must not hold child development facts as `confirmed` unless they come from the record |
| **Feedback** | The one natural question (`gap`), check-ins | `feedback_sent`, `rec_response` | Development answers stay on the record (draft `gap`); "not helpful" on a development card is a `rec_response` for the shared layer, not a check-in |
| **Recommendation history** | Events on the record (suggested, agreed, declined) | `rec_presented`, `rec_response`, `needKey` repetition | One identity: the candidate `needKey`. A decline is an event on the record and a `rec_response` with the same key |
| **Suppression** | `noInterventionPreferred`, `suppressed`, `covers[]` | Today budget, repetition, need-family coverage | The shared layer applies its budget; development supplies `covers[]` so an agreed focus suppresses overlapping coordination suggestions |
| **Pause, schedule change** | Read only (draft table superseded) | Not modelled | **Belongs to the shared attention layer**; both engines read it (C2) |
| **Supports in place** | `household_supports` (draft), one in use per slot | Not modelled | Development-only; the slot index enforces no accumulation |

**Not created, on purpose:** no development memory, no second signals log, no development notification table, no pause
table of our own.

## 46. Decisions that need both branches (coordination items)

- **C1 · Migration order.** The signals copy (draft §5) needs `household_signals` first. If the development persistence
  ships first, it writes no signals; nothing breaks.
- **C2 · Pause and schedule change.** Where they live (a shared household setting or table owned by the attention layer),
  their vocabulary, and that both engines honor them. Until decided, development reads `context` from its caller.
- **C3 · Identity and privacy of keys.** `needKey` uses the member id (`development:<uuid>:<skill>`). It fits
  `household_signals.subject_ref`, but `household_memory.subject_key` is pseudonymous by design. Decide: map member ids
  through `intel_pseudonyms` before anything reaches memory, or keep development keys out of memory entirely
  (recommended).
- **C4 · Surfacing.** Development candidates go to the Family Meeting by default. Their defect 1 (an item routed to a
  meeting after its due date, then held by the repetition rule) doesn't bite development, which has no due date, but the
  repetition rule must not treat "on the agenda" as "already shown" for a check-in that recurs each meeting.
- **C5 · Children in the AI path.** Development candidates carry children's names and stages. They should stay
  deterministic and out of model prompts unless the owner approves otherwise; the interface needs no model.
- **C6 · Coverage vocabulary.** `covers[]` uses skill ids, `rhythm:<job>` and `category:<area>`. Their need families must
  map onto these (or the reverse) for need-family coverage to work.

## 47. Potential conflicts with the parallel branch

1. **Two writers for the same fact**: their `development_decided` signal must stay a copy; if their learning ever writes
   development state, the two will diverge.
2. **Competing "Today" items**: their Today budget is 3 (1 with "fewer"); this layer only hints `family-meeting`.
   Development must never claim a Today slot on its own.
3. **Responsibility memory vs agreements**: their memory can mark someone as "usually" doing a job; the November
   agreement or a rhythm part must win (their correction 1 already makes agreements override habits).
4. **Pause**: if only one engine knows about a pause, the other keeps talking (C2).
5. **Lab sign-in**: their review notes the lab authenticates against production; this branch's lab never signs in and
   reads no database (sample households only).
6. **Shared files**: none changed by both branches so far. Their migrations 20261215–20261216 are not on this branch;
   `supabase/migrations/` is untouched here.

## 48. Recommended integration sequence

1. **Review and merge RC4** (print font and color fixes): independent, fixes live rendering.
2. **RC3 + RC5** (shared components, metadata and rules): code only, no data; the lab keeps working.
3. **RC1** (public Habit Builder): add routes to `routes.ts` with the dashboard rebuild, then index and link.
4. **Decide C2 and C3** with the coordination branch.
5. **RC7 as a reviewed migration** (gap columns, `household_supports`), without the superseded context table.
6. **RC6** wired to the real records and supports; candidates shown only in the Family Meeting.
7. **Coordination branch fixes its blockers** (defects 1–6) and applies its migration.
8. **Shared attention layer** consumes both candidate streams; the signals copy (C1) turns on.
9. **RC2**: replace the live March, September, October and November pages, only with approval and only after (5), since
   slots need persistence.

## 49. Verification (round 5)

- `npm run verify`: build ✓ (270 pages), article photos ✓, `check:site` **3 errors, none from this branch**: missing
  sections in `docs/editorial/pinterest/FP-27.md` and `IF-22.md`, which arrived from main (PR #509). Full test suite: **1819
  passed**, 107 skipped, 0 failing (the round-4 Pinterest failure is gone on main). `astro check`: 0 errors.
- `tests/responsibility-resources.test.ts`: **81** (7 new for seasonal consolidation; earlier this round: outcomes,
  retirement, capacity, the interface).
- Accessibility (axe-core 4.10, WCAG 2 A/AA + best practice, every lab view and the public builder): all contrast
  violations fixed; two remain, lab-only and minor: duplicate landmark labels when two sheets sit side by side (view 5),
  and the lab's aside nested in a landmark (view 2).
- Browser QA (`scripts/e2e/responsibility-lab-qa.mjs`): all checks pass at 390/768/1440, including the four seasonal
  print sets and the one-page habit plan; one Letter page per sheet in Chromium.
- 12-month print regression against the pre-branch CSS (Rivera sample, Chromium): same sheet and page counts for every
  month; text that was forced black is back in its approved colors (August keeps 36 of 295 dark elements, by design); the
  extra trailing PDF page and November's different sheet markup exist on main too.

## 50. Limitations

- **Safari/WebKit and iPhone printing**: not installed here; every print result is Chromium. The print CSS includes the
  Club's WebKit padding, but a real Safari and iOS print pass is still required before release.
- **Responsibility Cards**: product status and print files unconfirmed; the system names cards by title and never
  describes what they teach. Whether a card adequately teaches a skill can't be judged.
- VoiceOver, the iOS app bundle and production rendering of RC4 are untested.
- The seasonal walk uses the Rivera sample; a family whose rhythm already has three moments gets an honest "choose one to
  swap" and nothing printed (tested in logic, not shown in the lab).
- The Parker family is lab-only and stays out of the Club samples.

## 51. Remaining blockers

1. Owner decisions §40 (live month replacement, persistence, cards, CSS merge, builder indexing, the engine's two-focus
   constant).
2. Coordination items C1–C6 (§46).
3. Safari/iOS print verification.
4. The three Pinterest images and the two Pinterest plans on main (not this branch's work, but they fail `verify`).

## 52. Release-candidate manifest

| RC | Files | Commits |
| --- | --- | --- |
| RC1 Public Habit Builder | `src/pages/family-habit-builder.astro`, `src/lib/responsibility-resources/builder.ts`, `generic.ts` | 6d3072f, b26f4a5 (QA) |
| RC2 Seasonal resources | `src/data/responsibility-resources/seasonal-kits.ts`, `src/lib/responsibility-resources/seasonal.ts`, lab view 11 | 8525bac |
| RC3 Shared printable components | `src/lib/responsibility-resources/render.ts`, `team.ts`, `cards.ts` | e6043cd, 6d3072f, 8525bac |
| RC4 Font and color fixes | `src/styles/v21.css`, `src/components/club/plan/ClubPrintStyles.astro`, `src/styles/responsibility-print.css` | 6d3072f, b26f4a5 |
| RC5 Metadata and selection rules | `types.ts`, `support.ts`, `adapt.ts`, `simulate.ts`, `src/data/responsibility-resources/{index,scenarios,room-reset,kitchen-team,ready-for-tomorrow}.ts` | 6d3072f, a3bbe9c |
| RC6 Development interface | `src/lib/responsibility-resources/interface.ts` | ca318ca |
| RC7 Persistence proposal | `docs/product/responsibility-resources-schema-draft.sql` | fae06f8 (round 4 draft: 6d3072f) |

Each candidate can be reviewed on its own; RC1–RC3 share `render.ts`, so review RC3 first.

---

## Appendix: files read for this audit

Doctrine and architecture: `docs/product/*.md`, `docs/club/{PLAN_ARCHITECTURE,PERSONALIZATION,PERSONALIZATION_FOUNDATION,KIT_TEMPLATE,HABITS,FAMILY_MEETING,FAMILY_PROFILE,OCTOBER_PHASE2_DESIGN,YEAR_ONE_CALENDAR,WORKSHEET_PDF}.md`,
`docs/brand/TOOL-OUTPUT-DESIGN.md`, `docs/icon-asset-catalog.md`, `docs/ios/{V20_LAUNCH,APP_STORE_LAUNCH}.md`.
Code: `src/pages/app/club/*.astro`, `src/components/club/**`, `src/lib/club/{engines,personalize,plan,habits,meeting-guide}/*`,
`src/lib/family-development/*`, `src/data/club/{resources,month-pages,types,habit-library,family-meeting,family-colors}.ts`,
`src/data/club/kits/*`, `src/data/{responsibilities,responsibility-cards,free-tools,chore-recommendations}.ts`,
`src/data/guides/guide-directory.ts`, `src/components/family/*`, `src/lib/club/membership.ts`, `supabase/migrations/` (names only).
Rendered: `/app/club/{march,september,october,january,february,august}?sample=rivera` (dev build).
