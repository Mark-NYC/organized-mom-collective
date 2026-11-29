# Personalized responsibility resources: audit and blueprint

**Status:** Audit (§0–8, 2026-11-29) and **reference prototype built** (§9–13, round 2, same day). The owner approved
D1–D5 with qualifications and deferred D6 (§9). The prototype is an unlinked, sample-only page
(`/app/club/lab/ready-for-tomorrow`). No production data, migration, deployment, billing, entitlement, monthly page,
printable, generator or saved member work was changed. Sections 0–8 were read from the repository on branch
`claude/elegant-thompson-hksiay` (from `main` at `8cfc953`) and from the reference pages rendered locally with the
Rivera sample family. **Where §0–8 and §9–13 disagree, §9–13 is current.**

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

## Appendix: files read for this audit

Doctrine and architecture: `docs/product/*.md`, `docs/club/{PLAN_ARCHITECTURE,PERSONALIZATION,PERSONALIZATION_FOUNDATION,KIT_TEMPLATE,HABITS,FAMILY_MEETING,FAMILY_PROFILE,OCTOBER_PHASE2_DESIGN,YEAR_ONE_CALENDAR,WORKSHEET_PDF}.md`,
`docs/brand/TOOL-OUTPUT-DESIGN.md`, `docs/icon-asset-catalog.md`, `docs/ios/{V20_LAUNCH,APP_STORE_LAUNCH}.md`.
Code: `src/pages/app/club/*.astro`, `src/components/club/**`, `src/lib/club/{engines,personalize,plan,habits,meeting-guide}/*`,
`src/lib/family-development/*`, `src/data/club/{resources,month-pages,types,habit-library,family-meeting,family-colors}.ts`,
`src/data/club/kits/*`, `src/data/{responsibilities,responsibility-cards,free-tools,chore-recommendations}.ts`,
`src/data/guides/guide-directory.ts`, `src/components/family/*`, `src/lib/club/membership.ts`, `supabase/migrations/` (names only).
Rendered: `/app/club/{march,september,october,january,february,august}?sample=rivera` (dev build).
