-- Framed wall art, second pass (owner decisions 2026-12-03). Additive; no approved file, mapping UID or
-- customer price changes except You Belong Here's unsold, inactive 24 × 36.
--
-- 1. Frame line per design. 'unmounted' is the standard; 'mounted' keeps Heaven Is Our Home on the exact
--    Gelato products it has always been sold as (catalog.ts frameUid(frame, line)).
-- 2. 24 × 36 standard price $199.99 (catalog.ts FRAMES.defaultPriceCents): applied to You Belong Here's draft.
-- 3. Heaven Is Our Home registered as a legacy design (own hand-built page, prices, stock and mounted UIDs
--    unchanged). It joins availability monitoring (shop_wall_art_record_availability works on registered
--    variants) and the approval workflow: its pre-system production files are adopted (copied byte for byte to
--    wall-art/heaven-home/production/…-v1.pdf by shop-wall-art-admin `adopt-file`) and must be approved before
--    any Gelato draft. The generic shop-gelato-draft refuses registered wall art from now on.

-- 1 ------------------------------------------------------------------------------------------------
alter table public.shop_wall_art_designs add column if not exists frame_line text not null default 'unmounted';
alter table public.shop_wall_art_designs drop constraint if exists shop_wall_art_designs_frame_line_check;
alter table public.shop_wall_art_designs add constraint shop_wall_art_designs_frame_line_check check (frame_line in ('unmounted', 'mounted'));

-- A variant may point at a managed version or, until adopted, at Heaven's two pre-system files.
alter table public.shop_wall_art_variants drop constraint if exists shop_wall_art_variants_production_path_check;
alter table public.shop_wall_art_variants add constraint shop_wall_art_variants_production_path_check check (
  production_path is null
  or production_path ~ '^(family-definition|wall-art/[a-z0-9-]+)/production/[a-z0-9x-]+-v[0-9]{1,3}\.pdf$'
  or production_path ~ '^heaven-is-our-home/heaven-wood-(12x18|24x36)-production\.pdf$');

-- 2 ------------------------------------------------------------------------------------------------
update public.shop_products set price_cents = 19999, updated_at = now()
 where slug = 'you-belong-here-wood-24x36' and price_cents = 18999 and not active;

-- 3 ------------------------------------------------------------------------------------------------
insert into public.shop_wall_art_designs (slug, product_group, sku_code, title, page_path, collection, description, details,
  seo_title, seo_description, background, images, status, legacy_page, frame_line)
values ('heaven-home', 'heaven-home-wood', 'HEAVEN', 'Heaven Must Be Our Home Framed Wall Art', '/heaven-is-our-home-print', null,
  'Minimalist Christian wall art with typewriter lettering, inspired by C. S. Lewis. Natural wood frame, printed to order.',
  '{}', 'Heaven Must Be Our Home Framed Wall Art',
  'Minimalist Christian wall art with typewriter lettering, inspired by C. S. Lewis.',
  'white', '[]', 'active', true, 'mounted')
on conflict (slug) do nothing;

insert into public.shop_wall_art_variants (product_slug, design_slug, size, sku, offered, master_path, production_path, etsy_price_cents)
select p.slug, 'heaven-home', v.size, 'OMC-HEAVEN-WOOD-' || upper(v.size), true, null, g.storage_object_path, null
  from (values ('heaven-home-wood-12x18', '12x18'), ('heaven-home-wood-24x36', '24x36')) as v(slug, size)
  join public.shop_products p on p.slug = v.slug
  join public.shop_gelato_products g on g.product_id = p.id
 where g.product_uid = 'framed_poster_mounted_' || case v.size when '12x18' then '300x450-mm-12x18-inch' else '600x900-mm-24x36-inch' end
       || '_natural-wood_wood_w12xt22-mm_plexiglass_' || case v.size when '12x18' then '300x450-mm-12x18-inch' else '600x900-mm-24x36-inch' end
       || '_200-gsm-80lb-uncoated_4-0_ver'
on conflict (product_slug) do nothing;

-- Admin overview shows the line; the public RPC needs nothing new.
