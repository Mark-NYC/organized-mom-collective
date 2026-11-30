# Free resource analytics baseline

Status: events implemented 2026-11-30 (Stage 1 of the free resource architecture), **not yet deployed**. Nothing here is a
measured result. Build our own baseline from real traffic before changing conversion strategy; don't compare against
industry benchmarks.

## What each stage asks

| Stage | Question | Signals |
| --- | --- | --- |
| Acquisition | Are the right people arriving, and where from? | GA4 landing page × session source/medium (organic, Pinterest, email UTMs) |
| Activation | Do they use the resource? | `tool_start`, `tool_first_action`, `tool_return` |
| Capture | Does the email gate work? | `tool_gate_view` → `tool_gate_submit` → `tool_gate_success` / `tool_gate_error`, `tool_gate_dismiss` |
| Delivery | Did they get the result? | `tool_download_click` → `tool_download_complete` / `tool_download_error`, `tool_print` |
| Next step | Where do they go next? | `tool_related_click`, `cta_click` (by `cta_placement`) |
| Conversion | Paid, when relevant | `begin_checkout`, `purchase`, Club `club_trial_started` / `club_subscribed` |
| Retention | Do they come back? | `tool_return`, returning users in GA4, email UTMs (`utm_source=omc_email`) |

A drop between two adjacent signals points at the stage to work on: many visits but few `tool_start` is activation;
many `tool_gate_view` but few `tool_gate_submit` is capture; many `tool_gate_success` but few `tool_download_complete`
is delivery.

## Event dictionary

All tool events come from `toolEvent()` in `src/lib/tool-engagement.ts` and go to `window.dataLayer` and GA4 (`gtag`).
Every event carries `tool_id`, `source` and `page_path`. They never carry anything a visitor typed: no names, chores,
email addresses or file names (some file names include a child's name).

| Event | When | Extra properties | Where it fires |
| --- | --- | --- | --- |
| `tool_start` | A tool or the quiz begins | — | routine chart, chore chart, meal planner, quiz (`family-chaos-quiz`) |
| `tool_first_action` | First edit in a session | — | tools with builders (unchanged) |
| `tool_return` | Saved work restored on a later visit | — | every tool using `autosave()` in `src/lib/printable.ts` |
| `tool_complete` | Quiz finished | `result` (routines, spaces, ownership, connection) | quiz |
| `tool_download_click` | Download intent, before the email gate | `format` (pdf for PDF links) | every PNG export (`downloadPng`), every free PDF link |
| `tool_download_complete` | File handed to the browser | `format` (png, pdf) | same |
| `tool_download_error` | PNG export failed | `format` | `downloadPng` |
| `tool_print` | Browser print dialog opens (a Print button or Ctrl/Cmd+P) | — | every public page (`beforeprint` in `PublicLayout`) |
| `tool_gate_view` | Email gate shown | — | `src/lib/tool-email.ts` |
| `tool_gate_submit` | Email submitted | — | same |
| `tool_gate_success` | Signup saved, download continues | `marketing_opt_in` (true/false) | same |
| `tool_gate_error` | Signup not saved | `reason` (invalid, rate_limited, error, network) | same |
| `tool_gate_dismiss` | Gate closed without signing up | — | same |
| `tool_related_click` | Tools directory link | — | `/tools` (unchanged) |
| `cta_click` | Any `a[data-cta]` | placement, label, destination, device | `src/lib/analytics.ts` (unchanged) |

`tool_id` is the page's own id: the URL path (`routine-chart`, `planner`) for tools, the gate id (`guide-family-bathroom-reset`)
for gated PDFs. The same action fired twice within 1.5 s counts once, so tools that already report their own download
click are not double-counted.

## Internal traffic and test signups

- **Mark a browser as internal:** open any page once with `?internal=1` (for example
  `https://www.organizedmomcollective.com/?internal=1`). Clear it with `?internal=0`. The flag lives in this browser only
  (`localStorage` `omc:internal`).
- Marked browsers send `traffic_type=internal` with every GA4 event and don't load the Pinterest tag, so ad conversions stay clean.
- Email gate signups from a marked browser are saved with `first_utm_source = 'omc_internal'` (existing column, no schema
  change). Leave them out of reports:

```sql
-- Real free-resource signups (read-only)
select first_tool, count(*) as signups, count(*) filter (where marketing_opt_in) as opted_in
from tool_email_contacts
where coalesce(first_utm_source, '') <> 'omc_internal'
  and first_tool not like 'test%'
group by first_tool order by signups desc;
```

Rows created before this change can't be marked automatically. As of 2026-11-30 two rows use `first_tool = 'test-delete-me'`.

## GA4 settings to switch on (owner, in GA4 Admin)

1. **Data filters → Internal traffic:** the default filter matches `traffic_type = internal`. Set it to **Active** (it ships
   in Testing). Optionally also add a rule for the team's IP addresses under Data streams → Configure tag settings → Define internal traffic.
2. **Custom definitions → Create custom dimensions** (event scope): `tool_id`, `source`, `format`, `reason`, `result`,
   `marketing_opt_in`. Without these the event properties are collected but don't show in standard reports.
3. **Key events:** mark `tool_gate_success` and `tool_download_complete`.
4. Use DebugView with `?internal=1` set to watch events while testing.

## URL change to note in reports

From the Stage 1 deploy, public pages are served at their slash-less URL (`/tools`, not `/tools/`). GA4 page paths for the
same page will change from `/tools/` to `/tools` on that date. Compare periods by page title, or group both paths.

## Baseline plan

- Capture at least four weeks of deliberate traffic (Pinterest, search, email) after deploy before changing gates, page
  layouts or calls to action.
- Review monthly: one funnel per foundational tool (Family Meeting agenda, routine chart, chore chart, family
  responsibility chart, mental load worksheet, dinner planner) plus the gated guide PDFs.
- Change one thing at a time and use the 30/60/90-day decision rhythm from `docs/editorial/SEASONAL_ACQUISITION_PLAN.md`.
