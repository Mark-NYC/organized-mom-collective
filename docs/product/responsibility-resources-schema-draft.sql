-- DRAFT — NOT A MIGRATION. Do not copy into supabase/migrations/ without owner approval (decision D6/D13,
-- docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md §37). Proposed additive schema for responsibility resources:
-- the family's answer to the one natural question, the physical supports in place, and household context (pause,
-- schedule change). Builds on household_development (20261207, live in production). No existing table, row, function
-- or policy changes; no new progress vocabulary: outcomes stay the existing check-ins on household_development.

-- 1. The family's answer to "Is Andrew forgetting to tidy his room, or still learning what tidy looks like?"
--    Stored on the development record it's about; skipping the question stores nothing (never inferred).
alter table public.household_development
  add column if not exists gap text
    check (gap in ('skill','sequence','habit','finish','one-thing','environment','coordination','none')),
  add column if not exists gap_answered_on date;
-- Each answer is also a history event (who, when), like every other decision:
alter table public.household_development_events
  add column if not exists gap text
    check (gap in ('skill','sequence','habit','finish','one-thing','environment','coordination','none'));
-- New decision value for household_development_events.decision: 'answer' (the question was answered).

-- 2. Physical supports in place. A print document, never an agreement or a stage. Replaces the tab-only state of the
--    prototype and is the persistence decision D6 (on-demand resource instances).
create table if not exists public.household_supports (
  id               uuid primary key,                       -- made on the phone, resent on retry (idempotent)
  household_id     uuid not null references public.club_households(id) on delete cascade,
  development_id   uuid references public.household_development(id) on delete set null, -- a child's support
  rhythm_moment    text,                                   -- a team view: the Family Rhythm moment id (e.g. 'm1')
  member_ids       uuid[] not null default '{}',
  resource_id      text not null,                          -- 'room-reset', 'ready-for-tomorrow', 'kitchen-team', 'custom'
  resource_version integer not null,
  format           text not null check (format in ('responsibility-card','routine-chart','habit-card','small-reminder','family-rhythm','habit-builder')),
  kind             text not null check (kind in ('routine-chart','habit-card','checkpoint','place-cues','family-rhythm','habit-builder')),
  step_id          text,                                   -- a checkpoint's step
  slot             text not null,                          -- where it hangs: 'rhythm', 'moment:dinner', 'habit:<member>',
                                                           -- 'reminder:<member>:<step>', 'whole-jobs' (round 5, §45)
  state            jsonb not null,                         -- ResourceState: edits + the profile snapshot it was prepared from
  fingerprint      text not null,                          -- what prints; approval is checked against it
  approved_at      timestamptz,
  printed_at       timestamptz,
  placed_on        date,                                   -- when it went up (the family's "it's up")
  status           text not null default 'in-use' check (status in ('in-use','retired','replaced')),
  retired_on       date,
  retired_reason   text check (retired_reason in ('not-needed','replaced','not-used','family-choice')),
  replaced_by      uuid references public.household_supports(id),
  revision         integer not null default 1,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  check ((development_id is null) <> (rhythm_moment is null) or resource_id = 'custom')
);
create index if not exists household_supports_household on public.household_supports (household_id, status);
-- One printable in use per slot: a new print into a filled slot must replace (status 'replaced', replaced_by) the old
-- one in the same transaction. This is what keeps printables from accumulating, enforced by the database (§45).
create unique index if not exists household_supports_one_per_slot on public.household_supports (household_id, slot)
  where status = 'in-use';
alter table public.household_supports enable row level security;
-- select: the household's adults (same pattern as household_development); no direct insert/update/delete grants.

-- 3. SUPERSEDED in round 5 (§45, coordination item C2): household context (pause, resume, schedule change) is not
--    development-only. Both this layer and the coordination engine must honor a pause, so it belongs to the shared
--    attention layer, not to a development table. Kept here, commented out, for the record:
-- -- 3. Household context: a pause, a resume, a schedule change. Household-wide, append-only.
-- create table if not exists public.household_development_context (
--   id           uuid primary key,
--   household_id uuid not null references public.club_households(id) on delete cascade,
--   kind         text not null check (kind in ('pause','resume','schedule-change')),
--   happened_on  date not null,
--   note         text check (char_length(note) <= 200),
--   created_by   uuid not null,
--   created_at   timestamptz not null default now()
-- );
-- alter table public.household_development_context enable row level security;

-- 4. Functions (security definer, the household-function pattern since 20261124; household from auth.uid(), never input):
--   household_development_answer(p_development uuid, p_gap text, p_base integer)   -- Club access required; revision-checked
--   household_support_save(p jsonb, p_base integer)                                -- create/update; Club access required
--   household_support_retire(p_id uuid, p_reason text, p_replaced_by uuid)         -- never automatic; family action only
--   (household_development_context_add: superseded, see section 3)
--   household_supports()                                                            -- read: any adult, no Club check
--     (a lapsed membership keeps its supports visible and printable, like household_development())
-- 5. Learning signals (round 5, §45): when the coordination engine's learning is on, household_development_decide and
--    household_development_answer also append one household_signals row ('development_decided', subject_kind
--    'development', subject_ref the candidate needKey, value the check-in or gap). The signal is a copy for observation;
--    household_development stays authoritative. Requires that branch's migration first (C1).
-- Rollback: drop household_supports, the functions and the two added columns; agreements and development records stay.
