-- Product Studio database rules (supabase/migrations/20261227000000_product_studio.sql). Run by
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
