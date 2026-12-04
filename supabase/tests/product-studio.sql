-- Product Studio database rules (supabase/migrations/20261228000000_product_studio.sql). Run by
-- scripts/test-admin-sql.sh on a throwaway database after supabase-stub.sql and every migration.
\set ON_ERROR_STOP 1
\set QUIET 1

create function pg_temp.expect(ok boolean, msg text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
-- True when the statement raises (any error), with the error text containing `needle`.
create function pg_temp.raises(q text, needle text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when others then
  return position(needle in sqlerrm) > 0 or needle = '';
end $$;

begin;

-- Fixtures: one studio design with a version, and one approved version.
insert into public.studio_designs (slug, sku_code, title, engine, line) values ('test-family-name', 'TFN', 'Test Family Name', 'family-names@1', 'framed-natural-wood');
insert into public.studio_design_versions (design_slug, version, engine, config, config_sha256)
values ('test-family-name', 1, 'family-names@1', '{"a":1}', repeat('a', 64)),
       ('test-family-name', 2, 'family-names@1', '{"a":2}', repeat('b', 64));

select pg_temp.expect(pg_temp.raises($$update public.studio_design_versions set config = '{"a":9}' where design_slug = 'test-family-name' and version = 1$$, 'studio_version_immutable'),
  'a version''s config can never change');
select pg_temp.expect(pg_temp.raises($$delete from public.studio_design_versions where design_slug = 'test-family-name'$$, 'studio_version_immutable'),
  'versions can''t be deleted');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_design_versions (design_slug, version, engine, config, config_sha256) values ('test-family-name', 3, 'family-names@1', '{"a":1}', repeat('a', 64))$$, 'duplicate'),
  'the same config can''t be saved as two versions');
select pg_temp.expect(pg_temp.raises($$update public.studio_designs set live_version = 1 where slug = 'test-family-name'$$, 'studio_live_version_not_approved'),
  'an unapproved version can''t go live');
update public.studio_design_versions set approved_by = gen_random_uuid(), approved_at = now() where design_slug = 'test-family-name' and version = 1;
update public.studio_designs set live_version = 1 where slug = 'test-family-name';
select pg_temp.expect((select live_version from public.studio_designs where slug = 'test-family-name') = 1, 'an approved version can go live');
select pg_temp.expect(pg_temp.raises($$update public.studio_design_versions set approved_at = null where design_slug = 'test-family-name' and version = 1$$, 'studio_version_immutable'),
  'approval can''t be undone');
select pg_temp.expect(pg_temp.raises($$update public.studio_designs set engine = 'quote@1' where slug = 'test-family-name'$$, 'studio_identity_immutable'),
  'a design''s engine and SKU code are fixed');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_designs (slug, sku_code, title, engine, line) values ('other', 'TFN', 'Other', 'quote@1', 'framed-natural-wood')$$, 'duplicate'),
  'SKU codes are unique');

-- Files: path must carry the hash; immutable.
insert into public.studio_files (storage_object_path, design_slug, version, size, kind, sha256)
values ('studio/test-family-name/v1/12x16-' || repeat('c', 12) || '.pdf', 'test-family-name', 1, '12x16', 'static', repeat('c', 64));
select pg_temp.expect(pg_temp.raises($$insert into public.studio_files (storage_object_path, design_slug, version, size, kind, sha256) values ('studio/test-family-name/v1/16x20-' || repeat('d', 12) || '.pdf', 'test-family-name', 1, '16x20', 'static', repeat('e', 64))$$, 'check'),
  'a file path must name its own hash');
select pg_temp.expect(pg_temp.raises($$update public.studio_files set sha256 = repeat('f', 64) where design_slug = 'test-family-name'$$, 'studio_file_immutable'),
  'a production file record can''t be rewritten');

-- Fulfillment ledger: one claim per line, approved versions only, append-only.
select pg_temp.expect(public.studio_fulfillment_claim('etsy', '1001', 'test-family-name', 'test-family-name', 1, repeat('c', 64), null), 'first claim succeeds');
select pg_temp.expect(not public.studio_fulfillment_claim('etsy', '1001', 'test-family-name', 'test-family-name', 1, repeat('c', 64), null), 'a second claim of the same line is refused (no duplicate Gelato order)');
select pg_temp.expect(pg_temp.raises($$select public.studio_fulfillment_claim('etsy', '1002', 'test-family-name', 'test-family-name', 2, repeat('c', 64), null)$$, 'studio_version_not_approved'),
  'an unapproved version can''t be fulfilled');
select pg_temp.expect(public.studio_fulfillment_finish('etsy', '1001', 'uncertain', null, 'network_uncertain'), 'a claim can be finished once');
select pg_temp.expect(not public.studio_fulfillment_finish('etsy', '1001', 'drafted', 'g-1', null), 'a finished claim can''t be overwritten (uncertain is reconciled by hand)');
select pg_temp.expect(pg_temp.raises($$delete from public.studio_fulfillment$$, 'studio_fulfillment_append_only'), 'claims are never deleted');

-- An Etsy transaction an older ledger already holds can't be claimed again here.
insert into public.shop_etsy_listings (listing_id, product_slug) values ('4631935819', 'our-children') on conflict do nothing;
insert into public.shop_etsy_our_children_orders (transaction_id, receipt_id, listing_id, quantity, payment_status, answers, problems)
values ('2002', '3003', '4631935819', 1, 'paid', '{}', '{}');
select pg_temp.expect(not public.studio_fulfillment_claim('etsy', '2002', 'test-family-name', 'test-family-name', 1, repeat('c', 64), null), 'a transaction held by the Our Children ledger is refused');


-- Price floors: a studio product's variant can't exist or be repriced below its recorded floor.
insert into public.shop_products (slug, name, price_cents, active, stock) values ('test-family-name', 'Test Family Name', 9999, false, 0);
select pg_temp.expect(pg_temp.raises($$insert into public.shop_product_variants (product_id, variant_key, size, label, price_cents, enabled, gelato_product_uid) select id, 'wood-16x20', '16x20', '16 x 20', 9999, false, 'test-uid' from public.shop_products where slug = 'test-family-name'$$, 'studio_price_floor_missing'),
  'a studio variant without a recorded floor is refused');
insert into public.studio_price_floors (product_id, variant_key, min_price_cents, basis) select id, 'wood-16x20', 8176, '{}' from public.shop_products where slug = 'test-family-name';
select pg_temp.expect(pg_temp.raises($$insert into public.shop_product_variants (product_id, variant_key, size, label, price_cents, enabled, gelato_product_uid) select id, 'wood-16x20', '16x20', '16 x 20', 8000, false, 'test-uid' from public.shop_products where slug = 'test-family-name'$$, 'studio_price_below_floor'),
  'a studio variant priced below its floor is refused');
insert into public.shop_product_variants (product_id, variant_key, size, label, price_cents, enabled, gelato_product_uid) select id, 'wood-16x20', '16x20', '16 x 20', 10099, false, 'test-uid' from public.shop_products where slug = 'test-family-name';
select pg_temp.expect(pg_temp.raises($$update public.shop_product_variants set price_cents = 5000 where variant_key = 'wood-16x20' and product_id = (select id from public.shop_products where slug = 'test-family-name')$$, 'studio_price_below_floor'),
  'a studio variant can''t be repriced below its floor');
select pg_temp.expect(not pg_temp.raises($$update public.shop_product_variants set price_cents = price_cents where product_id not in (select p.id from public.shop_products p join public.studio_designs d on d.slug = p.slug)$$, ''),
  'non-studio variants are untouched by the floor guard');

-- Storefront: nothing shows until the product is active with an enabled size, and then only the live version.
select pg_temp.expect(public.studio_public_designs() = '[]'::jsonb, 'inactive studio products are not on the storefront');
update public.shop_products set active = true where slug = 'test-family-name';
select pg_temp.expect(public.studio_public_designs() = '[]'::jsonb, 'an active product with no enabled size is not on the storefront');
update public.shop_product_variants set enabled = true where product_id = (select id from public.shop_products where slug = 'test-family-name');
select pg_temp.expect((select public.studio_public_designs() -> 0 ->> 'design_version') = 'test-family-name@1', 'the storefront shows the live approved version');
select pg_temp.expect((select public.studio_public_designs() -> 0 -> 'sizes' -> 0 ->> 'price_cents') = '10099' and position('gelato' in public.studio_public_designs()::text) = 0, 'with current prices and no fulfillment details');

-- Public artwork: the storefront carries the outlines of website-licensed artwork the version prints with, and
-- drops a design whose artwork can't be shown on the website.
insert into public.studio_assets (kind, key, storage_path, sha256, media_type, license_kind, license_source, license_proof, licensed_uses, meta, approved_at)
values ('artwork', 'test/sprig', 'artwork/test/sprig-' || repeat('4', 12) || '.svg', repeat('4', 64), 'image/svg+xml', 'licensed', 'Shop', 'invoice 7', array['print', 'website'], '{"viewBox":{"w":10,"h":10},"rule":"nonzero","path":"M0 0L10 0L10 10Z"}', now()),
       ('artwork', 'test/print-only', 'artwork/test/print-only-' || repeat('5', 12) || '.svg', repeat('5', 64), 'image/svg+xml', 'licensed', 'Shop', 'invoice 8', array['print'], '{"viewBox":{"w":10,"h":10},"rule":"nonzero","path":"M0 0L1 1Z"}', now());
insert into public.studio_asset_uses (kind, key, design_slug, version, use) values ('artwork', 'test/sprig', 'test-family-name', 1, 'print');
select pg_temp.expect((public.studio_public_designs() -> 0 -> 'artwork' -> 0 ->> 'path') = 'M0 0L10 0L10 10Z', 'the storefront carries the website-licensed artwork outline');
insert into public.studio_asset_uses (kind, key, design_slug, version, use) values ('artwork', 'test/print-only', 'test-family-name', 1, 'print');
select pg_temp.expect(public.studio_public_designs() = '[]'::jsonb, 'a design printing artwork not licensed for the website is not listed');
delete from public.studio_asset_uses where key = 'test/print-only';

-- Listing media: pending on insert, files fixed, approval only through the full checklist, one per slot.
create function pg_temp.media(p_slot text, p_source text) returns uuid language sql as $$
  insert into public.studio_media (design_slug, version, slot, source, prompt_sha256, master, etsy, website, pinterest, alt_text, created_by)
  values ('test-family-name', 1, p_slot, p_source, case when p_source = 'gemini' then repeat('6', 64) end, '{}', '{}', '{}', '{}', 'alt', gen_random_uuid()) returning id $$;
create function pg_temp.review(p_source text) returns jsonb language sql as $$
  select case when p_source = 'real_photo' then '{"real_unedited":true,"matches_product":true,"crop_safe":true,"quality":true}'::jsonb
  else '{"text_exact":true,"artwork_exact":true,"proportions":true,"frame_spec":true,"scale":true,"crop_safe":true,"no_false_claims":true,"ai_artifacts":true,"etsy_honest":true}'::jsonb end $$;
select pg_temp.expect(pg_temp.raises($$insert into public.studio_media (design_slug, version, slot, source, prompt_sha256, master, etsy, website, pinterest, alt_text, created_by, status, rank) values ('test-family-name', 1, 'hero', 'gemini', repeat('6', 64), '{}', '{}', '{}', '{}', 'a', gen_random_uuid(), 'approved', 1)$$, 'studio_media_insert_pending_only'),
  'an image can''t be inserted already approved');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_media (design_slug, version, slot, source, master, etsy, website, pinterest, alt_text, created_by) values ('test-family-name', 1, 'real-photo', 'gemini', '{}', '{}', '{}', '{}', 'a', gen_random_uuid())$$, 'check'),
  'the real-photo slot only takes real photos');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_media (design_slug, version, slot, source, master, etsy, website, pinterest, alt_text, created_by) values ('test-family-name', 1, 'hero', 'gemini', '{}', '{}', '{}', '{}', 'a', gen_random_uuid())$$, 'check'),
  'a Gemini image must record the prompt that made it');
create temp table m as select pg_temp.media('hero', 'gemini') as hero1, pg_temp.media('hero', 'gemini') as hero2, pg_temp.media('real-photo', 'real_photo') as photo;
select pg_temp.expect(pg_temp.raises($$update public.studio_media set etsy = '{"path":"x"}' where id = (select hero1 from m)$$, 'studio_media_immutable'), 'an uploaded file can''t be swapped');
select pg_temp.expect(pg_temp.raises($$update public.studio_media set status = 'approved', rank = 1, reviewed_by = gen_random_uuid(), public_web = 'media/test-family-name/v1/' || (select hero1 from m) || '-web-' || repeat('a', 12) || '.jpg', public_pin = 'media/test-family-name/v1/' || (select hero1 from m) || '-pin-' || repeat('a', 12) || '.jpg', review = '{"text_exact":true}' where id = (select hero1 from m)$$, 'studio_media_review_incomplete'),
  'approval without the full checklist is refused, even by a direct update');
select pg_temp.expect(pg_temp.raises($$select public.studio_media_approve((select hero1 from m), (pg_temp.review('gemini') - 'etsy_honest'), null, gen_random_uuid(), 'w', 'p')$$, 'studio_media_review_incomplete'),
  'the approve function refuses a missing checklist item');
select pg_temp.expect(public.studio_media_approve((select hero1 from m), pg_temp.review('gemini'), null, gen_random_uuid(), 'media/test-family-name/v1/' || (select hero1 from m) || '-web-' || repeat('a', 12) || '.jpg', 'media/test-family-name/v1/' || (select hero1 from m) || '-pin-' || repeat('a', 12) || '.jpg') = 1,
  'a fully reviewed image is approved in first place');
select pg_temp.expect(public.studio_media_approve((select photo from m), pg_temp.review('real_photo'), null, gen_random_uuid(), 'media/test-family-name/v1/' || (select photo from m) || '-web-' || repeat('b', 12) || '.jpg', 'media/test-family-name/v1/' || (select photo from m) || '-pin-' || repeat('b', 12) || '.jpg') = 2,
  'the real photo goes next');
select pg_temp.expect(public.studio_media_approve((select hero2 from m), pg_temp.review('gemini'), 'sharper', gen_random_uuid(), 'media/test-family-name/v1/' || (select hero2 from m) || '-web-' || repeat('c', 12) || '.jpg', 'media/test-family-name/v1/' || (select hero2 from m) || '-pin-' || repeat('c', 12) || '.jpg') = 1,
  'a replacement hero takes the old hero''s place');
select pg_temp.expect((select status from public.studio_media where id = (select hero1 from m)) = 'replaced', 'and the old hero is marked replaced');
select pg_temp.expect(pg_temp.raises($$update public.studio_media set status = 'approved', rank = 3 where id = (select hero1 from m)$$, 'studio_media_bad_transition'), 'a replaced image can''t come back');
select pg_temp.expect(pg_temp.raises($$update public.studio_media set review = '{}' where id = (select hero2 from m)$$, 'studio_media_review_locked'), 'a review can''t be rewritten after the decision');
select pg_temp.expect(pg_temp.raises($$select public.studio_media_reorder('test-family-name', 1, array[(select hero2 from m)])$$, 'studio_media_reorder_mismatch'), 'reordering must name exactly the approved images');
select public.studio_media_reorder('test-family-name', 1, array[(select photo from m), (select hero2 from m)]);
select pg_temp.expect((select public.studio_public_designs() -> 0 -> 'gallery' -> 0 ->> 'slot') = 'real-photo' and jsonb_array_length(public.studio_public_designs() -> 0 -> 'gallery') = 2,
  'the storefront gallery shows only approved images, in the chosen order');
select pg_temp.expect(pg_temp.raises($$delete from public.studio_media$$, 'studio_media_immutable'), 'listing images are never deleted');

-- Asset registry: license and file are fixed at registration; approval and retirement are final.
select pg_temp.expect(pg_temp.raises($$insert into public.studio_assets (kind, key, storage_path, sha256, media_type, license_kind, license_source, license_proof, licensed_uses) values ('artwork', 'x', 'artwork/x-' || repeat('1', 12) || '.svg', repeat('2', 64), 'image/svg+xml', 'licensed', 'Shop', 'invoice 1', array['print'])$$, 'check'),
  'an asset''s storage path must carry its own hash');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_assets (kind, key, storage_path, sha256, media_type, license_kind, license_source, license_proof, licensed_uses) values ('artwork', 'x', 'artwork/x-' || repeat('2', 12) || '.svg', repeat('2', 64), 'image/svg+xml', 'licensed', 'Shop', ' ', array['print'])$$, 'check'),
  'an asset needs license proof');
insert into public.studio_assets (kind, key, storage_path, sha256, media_type, license_kind, license_source, license_proof, licensed_uses, meta)
values ('artwork', 'birth-flower/test', 'artwork/birth-flower/test-' || repeat('2', 12) || '.svg', repeat('2', 64), 'image/svg+xml', 'licensed', 'Shop', 'invoice 1', array['print'], '{"rule":"nonzero"}');
select pg_temp.expect(pg_temp.raises($$update public.studio_assets set licensed_uses = array['print', 'listing'] where key = 'birth-flower/test'$$, 'studio_asset_immutable'), 'licensed uses can''t be widened after registration');
update public.studio_assets set approved_at = now() where key = 'birth-flower/test';
select pg_temp.expect(pg_temp.raises($$update public.studio_assets set meta = '{}' where key = 'birth-flower/test'$$, 'studio_asset_immutable'), 'an approved asset''s measurements are frozen');
update public.studio_assets set retired_at = now() where key = 'birth-flower/test';
select pg_temp.expect(pg_temp.raises($$update public.studio_assets set retired_at = null where key = 'birth-flower/test'$$, 'studio_asset_immutable'), 'retirement is final');
select pg_temp.expect(pg_temp.raises($$delete from public.studio_assets where key = 'birth-flower/test'$$, 'studio_asset_immutable'), 'assets are never deleted');
select pg_temp.expect((select count(*) from public.studio_assets where kind = 'font' and approved_at is not null and license_kind = 'ofl') = 11, 'the 11 live fonts are registered as approved OFL');

-- Etsy: batches are immutable once proposed, approval is final, a listing row per version, never a legacy listing.
insert into public.studio_etsy_batches (id, items) values ('00000000-0000-4000-8000-0000000000b1', '[{"slug":"test-family-name","version":1}]');
select pg_temp.expect(pg_temp.raises($$update public.studio_etsy_batches set items = '[{"slug":"other","version":1}]'$$, ''), 'a proposed batch''s items can''t change');
update public.studio_etsy_batches set approved_at = now(), approved_by = gen_random_uuid();
select pg_temp.expect(pg_temp.raises($$update public.studio_etsy_batches set approved_at = null$$, ''), 'batch approval is final');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_etsy_listings (design_slug, version, batch_id, listing_id) values ('test-family-name', 1, '00000000-0000-4000-8000-0000000000b1', '4631935819')$$, 'studio_etsy_listing_is_legacy'),
  'a legacy Etsy listing can''t be claimed by the studio');
insert into public.studio_etsy_listings (design_slug, version, batch_id) values ('test-family-name', 1, '00000000-0000-4000-8000-0000000000b1');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_etsy_listings (design_slug, version, batch_id) values ('test-family-name', 1, '00000000-0000-4000-8000-0000000000b1')$$, 'duplicate'),
  'one Etsy draft per design version');
update public.studio_etsy_listings set listing_id = '7777', state = 'draft' where design_slug = 'test-family-name';
select pg_temp.expect(pg_temp.raises($$update public.studio_etsy_listings set listing_id = '8888' where design_slug = 'test-family-name'$$, 'studio_etsy_listing_immutable'), 'a recorded Etsy listing id can''t change');
select pg_temp.expect(pg_temp.raises($$delete from public.studio_etsy_listings$$, 'studio_etsy_listing_append_only'), 'Etsy listing records are never deleted');

-- Etsy orders: only for studio listings, never a transaction a legacy importer holds.
select pg_temp.expect(pg_temp.raises($$insert into public.studio_etsy_orders (transaction_id, receipt_id, listing_id, quantity) values ('3001', '4001', '4242', 1)$$, 'studio_etsy_order_unknown_listing'),
  'orders for listings the studio didn''t create are refused');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_etsy_orders (transaction_id, receipt_id, listing_id, quantity) values ('2002', '4001', '7777', 1)$$, 'studio_etsy_order_is_legacy'),
  'a transaction the Our Children importer holds is refused');
insert into public.studio_etsy_orders (transaction_id, receipt_id, listing_id, quantity, status) values ('3002', '4002', '7777', 1, 'ready');
select pg_temp.expect((select count(*) from public.studio_etsy_orders) = 1, 'a studio listing''s order is recorded');

-- Listing images: content-addressed paths only.
select pg_temp.expect(pg_temp.raises($$insert into public.studio_listing_images (design_slug, version, rank, storage_path, sha256, kind, alt_text, width, height) values ('test-family-name', 1, 1, 'listing/other/hero.png', repeat('3', 64), 'hero', 'x', 3000, 2400)$$, 'check'),
  'a listing image path must be content-addressed');

-- Sample orders: insert-only.
insert into public.studio_sample_orders (id, design_slug, version, size, product_slug, recipient, created_by) values ('s-test-1', 'test-family-name', 1, '16x20', 'test-family-name-wood-16x20', '{}', gen_random_uuid());
select pg_temp.expect(pg_temp.raises($$update public.studio_sample_orders set size = '24x36'$$, 'studio_sample_order_immutable'), 'a sample line can''t be edited after creation');

-- Storefront access: the public function is callable by anonymous visitors; the tables are not.
set local role anon;
select pg_temp.expect(jsonb_typeof(public.studio_public_designs()) = 'array', 'anon can read the storefront list');
select pg_temp.expect(pg_temp.raises($$select * from public.studio_assets$$, 'permission'), 'anon can''t read the asset registry');
select pg_temp.expect(pg_temp.raises($$select * from public.studio_media$$, 'permission'), 'anon can''t read listing media records');
select pg_temp.expect(pg_temp.raises($$select public.studio_media_approve(gen_random_uuid(), '{}', null, null, null, null)$$, 'permission'), 'anon can''t approve listing images');
reset role;

-- Personalized checkout registry: exactly the two legacy slugs, studio products only by registration.
select pg_temp.expect((select array_agg(slug order by slug) from public.shop_personalized_products) = array['family-house-rules', 'our-children'],
  'registry seeded with exactly the previous whitelist');

-- Access: nothing is visible to API roles.
set local role anon;
select pg_temp.expect(pg_temp.raises($$select * from public.studio_designs$$, 'permission'), 'anon can''t read designs');
select pg_temp.expect(pg_temp.raises($$select public.studio_fulfillment_claim('etsy', '9', 'x', 'test-family-name', 1, repeat('c', 64), null)$$, 'permission'), 'anon can''t claim');
reset role;
set local role authenticated;
select pg_temp.expect(pg_temp.raises($$select * from public.studio_fulfillment$$, 'permission'), 'signed-in users can''t read the ledger');
select pg_temp.expect(pg_temp.raises($$insert into public.studio_designs (slug, sku_code, title, engine, line) values ('x', 'XX', 'xxx', 'quote@1', 'l')$$, 'permission'), 'signed-in users can''t create designs');
reset role;

rollback;
