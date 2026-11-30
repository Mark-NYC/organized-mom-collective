import { existsSync, readdirSync, renameSync, rmdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Clean public URLs on Cloudflare Pages.
 *
 * Astro writes each page as `<path>/index.html`. Cloudflare Pages serves that file at `<path>/` and answers the
 * slash-less `<path>` with a 308 redirect, while every canonical, sitemap entry and internal link on the site uses
 * the slash-less URL (CLAUDE.md: no trailing slash). Search engines then see canonicals that redirect.
 *
 * After the build, this moves each public page to `<path>.html`, which Cloudflare Pages serves at `<path>` (200)
 * and redirects `<path>/` and `<path>.html` to (308). Verified with `wrangler pages dev`, which uses the same asset
 * routing as production.
 *
 * Left as they are (folder pages, unchanged behavior): the companion and iPhone-app pages under /app (the service
 * worker precache and the iOS bridge expect folders), the Club and admin areas (their security headers in
 * public/_headers are written for the folder URLs) and the home page.
 */

/** URL prefixes whose pages keep the folder layout. */
export const KEEP_FOLDER_PREFIXES = ['/app', '/club', '/admin', '/survey/admin'];

/** dist-relative `a/b/index.html` → the page's URL path `/a/b`, or null for anything that isn't a folder page. */
export function pagePathOf(relativeFile) {
  const p = '/' + relativeFile.split(sep).join('/');
  if (!p.endsWith('/index.html')) return null;
  const path = p.slice(0, -'/index.html'.length);
  return path === '' ? '/' : path;
}

/** Whether a page at `path` should be served as `<path>.html`. */
export function shouldFlatten(path) {
  if (path === '/') return false;
  return !KEEP_FOLDER_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Move every public folder page in `root` to `<path>.html`. Returns the URL paths that moved. */
export function flattenPublicPages(root) {
  const moved = [];
  for (const file of walk(root)) {
    const path = pagePathOf(relative(root, file));
    if (!path || !shouldFlatten(path)) continue;
    const target = join(root, path.slice(1) + '.html');
    if (existsSync(target)) throw new Error(`clean URLs: both ${path}/index.html and ${path}.html exist`);
    renameSync(file, target);
    moved.push(path);
    // Remove the folder only when the page was all it held (sub-pages like /guides/x stay).
    const folder = dirname(file);
    if (readdirSync(folder).length === 0) rmdirSync(folder);
  }
  return moved.sort();
}

export default function cloudflareCleanUrls() {
  return {
    name: 'omc-cloudflare-clean-urls',
    hooks: {
      /** @param {{ dir: URL, logger: { info: (m: string) => void } }} options */
      'astro:build:done': ({ dir, logger }) => {
        const moved = flattenPublicPages(fileURLToPath(dir));
        logger.info(`${moved.length} public pages written as <path>.html for slash-less URLs`);
      },
    },
  };
}
