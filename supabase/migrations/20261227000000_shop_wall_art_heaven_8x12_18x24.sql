-- Heaven Is Our Home: the two sizes it sells on Etsy but not yet through the system (8 x 12 and 18 x 24).
-- Additive. Nothing here activates a product, enables a Gelato mapping or approves a file.
--
-- 1. The 8 x 12 size enters the wall art tables. Gelato's "8x12" in this frame family is A4 paper (210 x 297 mm);
--    the verified mounted UID is framed_poster_mounted_210x297mm-8x12-inch_…_a4-8x12-inch_… (catalog.ts EXTRA_FRAMES).
--    SKUs and preview references accept a one-digit first dimension (OMC-HEAVEN-WOOD-8X12, preview-…-wood-8x12-v1).
-- 2. heaven-home-wood-8x12 and heaven-home-wood-18x24: inactive shop products (copy, tax code and limits of the
--    12 x 18), each with a DISABLED Gelato mapping on the mounted UID and no file. Their production files are built
--    from masters by shop-wall-art-admin and must be approved by the owner (approve-file enables the mapping).
--    Website prices are placeholders equal to the Etsy prices (owner decision pending; see GELATO.md); the
--    products stay off until the owner switches them on in Products & stock.
-- 3. The Etsy prices the owner gave (2026-12-04) are recorded on all four Heaven variants. Website prices of the
--    two existing sizes are unchanged.

alter table public.shop_wall_art_variants drop constraint shop_wall_art_variants_size_check;
alter table public.shop_wall_art_variants add constraint shop_wall_art_variants_size_check
  check (size in ('8x12', '12x16', '12x18', '16x20', '18x24', '24x32', '24x36'));
alter table public.shop_wall_art_variants drop constraint shop_wall_art_variants_sku_check;
alter table public.shop_wall_art_variants add constraint shop_wall_art_variants_sku_check
  check (sku ~ '^OMC-[A-Z0-9]{2,8}-WOOD-[0-9]{1,2}X[0-9]{2}$');
alter table public.shop_wall_art_masters drop constraint shop_wall_art_masters_storage_object_path_check;
alter table public.shop_wall_art_masters add constraint shop_wall_art_masters_storage_object_path_check
  check (storage_object_path ~ '^wall-art/[a-z0-9-]+/masters/(8x12|12x16|12x18|16x20|18x24|24x32|24x36)-[0-9a-f]{12}\.(pdf|svg)$');
alter table public.shop_wall_art_drafts drop constraint shop_wall_art_drafts_reference_check;
alter table public.shop_wall_art_drafts add constraint shop_wall_art_drafts_reference_check
  check (reference ~ '^(preview-[a-z0-9-]+-wood-[0-9]{1,2}x[0-9]{2}(-v[0-9]{1,3})?|etsy-tx-[0-9]{1,20})$');

insert into public.shop_products (slug, name, edition, description, details, price_cents, currency, weeks, images, active, stock,
  max_per_order, includes_companion, sort, ship_units, kind, files, tax_code, low_stock_threshold)
select n.slug, p.name, n.edition, p.description, p.details, n.price, p.currency, p.weeks, p.images, false, p.stock,
  p.max_per_order, p.includes_companion, p.sort, p.ship_units, p.kind, p.files, p.tax_code, p.low_stock_threshold
  from public.shop_products p,
       (values ('heaven-home-wood-8x12', 'Natural wood frame, 8 × 12 in', 5999),
               ('heaven-home-wood-18x24', 'Natural wood frame, 18 × 24 in', 9499)) as n(slug, edition, price)
 where p.slug = 'heaven-home-wood-12x18'
on conflict (slug) do nothing;

insert into public.shop_gelato_products (product_id, product_uid, print_file_url, page_count, enabled, storage_object_path)
select p.id, u.uid, null, 1, false, null
  from public.shop_products p
  join (values
    ('heaven-home-wood-8x12', 'framed_poster_mounted_210x297mm-8x12-inch_natural-wood_wood_w12xt22-mm_plexiglass_a4-8x12-inch_200-gsm-80lb-uncoated_4-0_ver'),
    ('heaven-home-wood-18x24', 'framed_poster_mounted_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver')
  ) as u(slug, uid) on u.slug = p.slug
on conflict (product_id) do nothing;

insert into public.shop_wall_art_variants (product_slug, design_slug, size, sku, offered, master_path, production_path, etsy_price_cents)
values ('heaven-home-wood-8x12', 'heaven-home', '8x12', 'OMC-HEAVEN-WOOD-8X12', true, null, null, 5999),
       ('heaven-home-wood-18x24', 'heaven-home', '18x24', 'OMC-HEAVEN-WOOD-18X24', true, null, null, 9499)
on conflict (product_slug) do nothing;

update public.shop_wall_art_variants set etsy_price_cents = 6499, updated_at = now() where product_slug = 'heaven-home-wood-12x18' and etsy_price_cents is null;
update public.shop_wall_art_variants set etsy_price_cents = 15999, updated_at = now() where product_slug = 'heaven-home-wood-24x36' and etsy_price_cents is null;
