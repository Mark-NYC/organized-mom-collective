/**
 * Lightweight tool funnel events. Fires only on actions, never on typing values.
 * No personal names, chores, notes, file names or other form content is sent.
 * Uses existing analytics vendors when present; otherwise the event remains in dataLayer.
 *
 * Funnel stages (docs/operations/ANALYTICS_BASELINE.md):
 *   activation  tool_start, tool_first_action, tool_return (saved work restored on a later visit)
 *   capture     tool_gate_view, tool_gate_submit, tool_gate_success, tool_gate_error, tool_gate_dismiss
 *   delivery    tool_download_click, tool_download_complete, tool_download_error, tool_print
 *   next step   tool_related_click (plus cta_click from src/lib/analytics.ts)
 *   quiz        tool_start / tool_complete with tool_id "family-chaos-quiz"
 */
export type ToolAction =
  | 'tool_start' | 'tool_first_action' | 'tool_return' | 'tool_complete'
  | 'tool_download_click' | 'tool_download_complete' | 'tool_download_error' | 'tool_print'
  | 'tool_gate_view' | 'tool_gate_submit' | 'tool_gate_success' | 'tool_gate_error' | 'tool_gate_dismiss'
  | 'tool_related_click' | 'tool_plan_preview' | 'tool_plan_download';

/** Extra event properties: short enums only (a result type, a yes/no), never anything a visitor typed. */
export type ToolEventExtra = Record<string, string | boolean>;

/** Browser flag for the team's own visits: set with ?internal=1, cleared with ?internal=0 (see BaseLayout). */
export const INTERNAL_FLAG = 'omc:internal';
export function isInternalTraffic(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(INTERNAL_FLAG) === '1'; } catch { return false; }
}

/** The tool a page holds, from its URL: /chore-chart → chore-chart, /guides/x → guides-x, / → home. */
export function toolIdFromPath(pathname: string): string {
  return pathname.replace(/\.html$/, '').replace(/^\/+|\/+$/g, '').replace(/\//g, '-').toLowerCase() || 'home';
}

// The same action twice within a moment is one action: a double-click, or a tool that reports its own click
// before calling the shared download code that reports it too.
const DEDUPE_MS = 1500;
const lastFired = new Map<string, number>();

export function toolEvent(action: ToolAction, tool: string, source = 'tool_page', extra: ToolEventExtra = {}) {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - (lastFired.get(action) ?? -Infinity) < DEDUPE_MS) return;
  lastFired.set(action, now);
  const detail: Record<string, string | boolean> = { event: action, tool_id: tool, source, page_path: location.pathname, ...extra };
  if (isInternalTraffic()) detail.traffic_type = 'internal';
  const w = window as typeof window & {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    plausible?: (event: string, opts: { props: Record<string, string | boolean> }) => void;
    umami?: { track: (event: string, props: Record<string, string | boolean>) => void };
  };
  try {
    (w.dataLayer ??= []).push(detail);
    const { event, ...props } = detail;
    w.gtag?.('event', event as string, props);
    w.plausible?.(event as string, { props });
    w.umami?.track(event as string, props);
    window.dispatchEvent(new CustomEvent('omc:tool', { detail }));
  } catch { /* Analytics must never interrupt a tool. */ }
}

/** Test hook: forget recent actions so each test starts clean. */
export function resetToolEventDedupe() { lastFired.clear(); }
