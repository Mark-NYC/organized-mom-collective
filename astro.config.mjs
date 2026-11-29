// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import offlinePrecache from './offline-precache.mjs';
import cloudflareRedirects from './cloudflare-redirects.mjs';

import { labEnabled } from './lab-enabled.mjs';

/** The Household Intelligence Lab route, only in builds where labEnabled() (lab-enabled.mjs). */
/** @returns {import('astro').AstroIntegration} */
const intelligenceLab = () => ({
  name: 'intelligence-lab',
  hooks: { 'astro:config:setup': ({ injectRoute }) => { if (labEnabled()) injectRoute({ pattern: '/preview/intelligence-lab', entrypoint: './src/lab/intelligence-lab.astro' }); } },
});

export default defineConfig({
  // Production host — used for canonical URLs, og:url, JSON-LD and the sitemap. www, because the site is
  // served there (Pinterest's catalog feed uses www too).
  site: 'https://www.organizedmomcollective.com',
  integrations: [react(), mdx(), offlinePrecache(), cloudflareRedirects(), intelligenceLab()],
  // Old WordPress URLs printed in paid PDFs: keep them working (see README → Redirects). On Cloudflare
  // each is also a permanent (301) server redirect, written to dist/_redirects by cloudflare-redirects.mjs.
  redirects: {
    // The policy page's old address: now Returns & Refunds.
    '/refunds': '/returns',
    '/command-center-reset-where-did-my-time-go-how-to-spot-and-stop-energy-leaks-in-your-week': '/resources/where-does-my-time-go',
    // Short address for IF-03 (Pins, print). One page, one canonical: the article.
    '/chores-for-kids-by-age': '/resources/chores-for-kids-by-age',
    // The Club's old join page: its offer button now opens Stripe Checkout directly.
    '/club/join': '/club#offer',
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
