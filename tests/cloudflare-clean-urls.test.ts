import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenPublicPages, pagePathOf, shouldFlatten } from '../cloudflare-clean-urls.mjs';

describe('clean public URLs for Cloudflare Pages', () => {
  it('maps folder pages to their URL path', () => {
    expect(pagePathOf('index.html')).toBe('/');
    expect(pagePathOf(join('tools', 'index.html'))).toBe('/tools');
    expect(pagePathOf(join('guides', 'family-bathroom-reset', 'index.html'))).toBe('/guides/family-bathroom-reset');
    expect(pagePathOf('404.html')).toBeNull();
    expect(pagePathOf(join('_astro', 'x.js'))).toBeNull();
  });

  it('flattens public pages but keeps the home page, the app, the Club and admin as folders', () => {
    for (const p of ['/tools', '/guides', '/guides/family-bathroom-reset', '/resources/chores-for-kids-by-age', '/club-2', '/survey', '/refunds'])
      expect(shouldFlatten(p), p).toBe(true);
    for (const p of ['/', '/app', '/app/cleaning', '/club', '/club/welcome', '/admin', '/admin/pages', '/survey/admin'])
      expect(shouldFlatten(p), p).toBe(false);
  });

  it('moves files, keeps sub-pages and removes only emptied folders', () => {
    const root = mkdtempSync(join(tmpdir(), 'omc-clean-'));
    const page = (rel: string) => { mkdirSync(join(root, rel), { recursive: true }); writeFileSync(join(root, rel, 'index.html'), rel); };
    writeFileSync(join(root, 'index.html'), 'home');
    page('tools'); page('guides'); page('guides/family-bathroom-reset'); page('app'); page('app/cleaning'); page('club');
    const moved = flattenPublicPages(root);
    expect(moved).toEqual(['/guides', '/guides/family-bathroom-reset', '/tools']);
    expect(existsSync(join(root, 'tools.html'))).toBe(true);
    expect(existsSync(join(root, 'tools'))).toBe(false);
    expect(existsSync(join(root, 'guides.html'))).toBe(true);
    expect(existsSync(join(root, 'guides', 'family-bathroom-reset.html'))).toBe(true);
    expect(existsSync(join(root, 'app', 'cleaning', 'index.html'))).toBe(true);
    expect(existsSync(join(root, 'club', 'index.html'))).toBe(true);
    expect(existsSync(join(root, 'index.html'))).toBe(true);
  });
});
