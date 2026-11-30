/**
 * Sitemap of the public, indexable pages. The companion app (/app/…), the
 * QR redirect (/start) and the 404 are noindex and left out on purpose, as are
 * draft articles (getArticles() drops them in production).
 */
import type { APIRoute } from 'astro';
import { getArticles, isoDate } from '../lib/articles';
import { pillars } from '../data/pillars';
import { privacyPublished, routes } from '../routes';
import { weeklyReset } from '../data/weekly-reset';
import { mug } from '../data/mug';
import { guides, guideUrl } from '../data/guides/guide-directory';

/**
 * Published inspiration galleries (each page decides its own readiness; scripts/check-site.mjs fails the build if one
 * listed here is noindex, or an indexable one is missing).
 */
const GALLERIES = [
  'small-mudroom-ideas',
  'mudroom-ideas',
  'beautiful-toy-storage-ideas-family-living-rooms',
  'closet-organization-ideas-small-closets',
  'cozy-living-room-ideas-for-families-with-kids',
  'outdoor-patio-ideas',
  'pantry-organization-ideas',
  'small-laundry-room-organization-ideas',
];

export const GET: APIRoute = async ({ site }) => {
  const articles = await getArticles();
  const used = new Set(articles.map((a) => a.data.pillar));
  const latest = articles.length ? isoDate(new Date(Math.max(...articles.map((a) => (a.data.updated ?? a.data.published).valueOf())))) : undefined;

  const entries: { path: string; lastmod?: string }[] = [
    { path: routes.home },
    { path: routes.freeTools },
    { path: routes.calendar },
    { path: routes.shop },
    { path: routes.companion },
    { path: routes.support },
    { path: routes.returns },
    ...(privacyPublished() ? [{ path: routes.privacy }] : []),
    { path: routes.planner },
    { path: routes.pantry },
    { path: routes.tryCalendar },
    { path: routes.choreChart },
    { path: routes.backToSchool },
    { path: routes.screenTime },
    { path: routes.routineChart },
    { path: routes.homeschoolRhythm },
    { path: routes.springCleaning },
    { path: routes.fallCleaning },
    { path: routes.newYearDeclutter },
    { path: routes.paperBlitz },
    { path: routes.laundrySystem },
    { path: routes.closetReset },
    { path: routes.lunchSnackStation },
    { path: routes.commandCenterSetup },
    { path: routes.travelChecklist },
    { path: routes.fallPantry },
    { path: routes.gratitudeTracker },
    { path: routes.holidayGifts },
    { path: routes.thanksgivingPlan },
    { path: routes.decemberCountdown },
    { path: routes.mealPlanner },
    { path: routes.mentalLoad },
    { path: routes.familyMeetingAgenda },
    { path: routes.familyResponsibilityBuilder },
    { path: '/quizzes/family-chaos' },
    { path: routes.scheduler },
    { path: routes.ourStory },
    // Practical guides: the hub and every guide in the registry.
    { path: routes.guides },
    ...guides.map((g) => ({ path: guideUrl(g) })),
    // Noindex until it can be bought (buyUrl set).
    ...(weeklyReset.buyUrl ? [{ path: routes.weeklyReset }] : []),
    ...(mug.buyUrl ? [{ path: routes.mug }] : []),
    // The hub is noindex until it has articles.
    ...(articles.length ? [{ path: routes.resources, lastmod: latest }] : []),
    ...pillars.filter((p) => used.has(p.id)).map((p) => ({ path: routes.pillar(p.id) })),
    ...articles.map((a) => ({ path: routes.article(a.id), lastmod: isoDate(a.data.updated ?? a.data.published) })),
    ...GALLERIES.map((slug) => ({ path: `/resources/${slug}` })),
  ];

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (e) => `  <url><loc>${new URL(e.path, site).href}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`,
    ),
    '</urlset>',
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
