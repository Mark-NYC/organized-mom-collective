import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isInternalTraffic, resetToolEventDedupe, toolEvent, toolIdFromPath } from '../src/lib/tool-engagement';

let store: Record<string, string>;
let dataLayer: Record<string, unknown>[];
let gtag: ReturnType<typeof vi.fn>;

beforeEach(() => {
  store = {};
  dataLayer = [];
  gtag = vi.fn();
  const win = { dataLayer, gtag, dispatchEvent: vi.fn() };
  vi.stubGlobal('window', win);
  vi.stubGlobal('location', { pathname: '/routine-chart' });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } });
  vi.stubGlobal('CustomEvent', class { constructor(public type: string, public init: unknown) {} });
  resetToolEventDedupe();
});
afterEach(() => vi.unstubAllGlobals());

describe('tool engagement events', () => {
  it('maps URLs to tool ids', () => {
    expect(toolIdFromPath('/routine-chart')).toBe('routine-chart');
    expect(toolIdFromPath('/routine-chart/')).toBe('routine-chart');
    expect(toolIdFromPath('/guides/family-bathroom-reset')).toBe('guides-family-bathroom-reset');
    expect(toolIdFromPath('/meal-planner.html')).toBe('meal-planner');
    expect(toolIdFromPath('/')).toBe('home');
  });

  it('sends the action, tool and safe extras to dataLayer and GA4', () => {
    toolEvent('tool_gate_success', 'routine-chart', 'email_gate', { marketing_opt_in: false });
    expect(dataLayer).toEqual([{ event: 'tool_gate_success', tool_id: 'routine-chart', source: 'email_gate', page_path: '/routine-chart', marketing_opt_in: false }]);
    expect(gtag).toHaveBeenCalledWith('event', 'tool_gate_success', { tool_id: 'routine-chart', source: 'email_gate', page_path: '/routine-chart', marketing_opt_in: false });
  });

  it('counts the same action once when a tool and the shared download code both report it', () => {
    toolEvent('tool_download_click', 'routine-chart');
    toolEvent('tool_download_click', 'routine-chart');
    toolEvent('tool_download_complete', 'routine-chart');
    expect(dataLayer.map((e) => e.event)).toEqual(['tool_download_click', 'tool_download_complete']);
  });

  it('marks the team’s own visits as internal traffic', () => {
    expect(isInternalTraffic()).toBe(false);
    store['omc:internal'] = '1';
    expect(isInternalTraffic()).toBe(true);
    toolEvent('tool_print', 'routine-chart', 'print');
    expect(dataLayer[0].traffic_type).toBe('internal');
  });
});
