/**
 * Sitemap of the public, indexable pages. The companion app (/app/…), the
 * QR redirect (/start) and the 404 are noindex and left out on purpose, as are
 * draft articles (getArticles() drops them in production).
 */
import type { APIRoute } from 'astro';
import { getArticles, isoDate } from '../lib/articles';
import { pillars } from '../data/pillars';
import { routes } from '../routes';
import { privacyPublished } from '../lib/privacy';
import { weeklyReset } from '../data/weekly-reset';
import { mug } from '../data/mug';
import { HOUSE_RULES_LAUNCHED } from '../data/house-rules';
import { getGeneratedDesigns } from '../data/wall-art';
import { getStudioDesigns, studioPath } from '../data/studio';

export const GET: APIRoute = async ({ site }) => {
  const articles = await getArticles();
  const used = new Set(articles.map((a) => a.data.pillar));
  const latest = articles.length ? isoDate(new Date(Math.max(...articles.map((a) => (a.data.updated ?? a.data.published).valueOf())))) : undefined;

  const wallArt = await getGeneratedDesigns();
  const studio = await getStudioDesigns();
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
    // Framed wall art: Family Definition's own page and every generated design page (src/data/wall-art.ts).
    { path: routes.familyDefinitionPrint },
    ...wallArt.map((d) => ({ path: d.page_path, lastmod: d.updated_at?.slice(0, 10) })),
    // Product Studio designs on sale (src/data/studio.ts).
    ...studio.map((d) => ({ path: studioPath(d.slug) })),
    // Noindex until it can be bought (buyUrl set).
    ...(weeklyReset.buyUrl ? [{ path: routes.weeklyReset }] : []),
    ...(mug.buyUrl ? [{ path: routes.mug }] : []),
    // Noindex until the owner activates it (src/data/house-rules.ts).
    ...(HOUSE_RULES_LAUNCHED ? [{ path: routes.familyHouseRules }] : []),
    // The hub is noindex until it has articles.
    ...(articles.length ? [{ path: routes.resources, lastmod: latest }] : []),
    ...pillars.filter((p) => used.has(p.id)).map((p) => ({ path: routes.pillar(p.id) })),
    ...articles.map((a) => ({ path: routes.article(a.id), lastmod: isoDate(a.data.updated ?? a.data.published) })),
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
