-- Reusable framed wall art: designs (artwork identity) separated from the physical frame (Gelato UID per
-- size, supabase/functions/_shared/wall-art/catalog.ts). Additive: every existing table keeps its rows;
-- Family Definition's products, prices, stock, mappings and approved files are not changed.
--
--   shop_wall_art_designs   one row per artwork (title, copy, SEO, images, status)
--   shop_wall_art_variants  one row per design × size = one shop product (unique slug + SKU)
--   shop_wall_art_masters   every uploaded master (PDF/SVG) with its validation report; never overwritten
--
-- Fulfillment resolves an order item by its product slug → variant → design; never by a UID or a size.
-- Gelato UIDs repeat across designs (same frame), so nothing here is unique on product_uid.

-- 1. Designs -------------------------------------------------------------------------------------
create table if not exists public.shop_wall_art_designs (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+){0,7}$'),
  product_group text not null unique check (product_group = slug || '-wood'),
  sku_code text not null unique check (sku_code ~ '^[A-Z0-9]{2,8}$'),
  title text not null check (length(title) between 3 and 120),
  page_path text not null unique check (page_path ~ '^/[a-z0-9-]+$'),
  collection text check (collection is null or length(collection) <= 80),
  description text not null default '' check (length(description) <= 600),
  story text check (story is null or length(story) <= 2000),
  details text[] not null default '{}',
  seo_title text check (seo_title is null or length(seo_title) <= 70),
  seo_description text check (seo_description is null or length(seo_description) <= 170),
  -- 'white': trim-only masters get a white bleed. 'full-bleed': masters must include their own 4 mm bleed.
  background text not null default 'white' check (background in ('white', 'full-bleed')),
  images jsonb not null default '[]'::jsonb check (jsonb_typeof(images) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'retired')),
  -- true: the design has its own hand-built page (Family Definition) and isn't generated.
  legacy_page boolean not null default false,
  attribution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (legacy_page or page_path = '/' || slug || '-wall-art')
);
alter table public.shop_wall_art_designs enable row level security;
revoke all on public.shop_wall_art_designs from anon, authenticated;
grant select, insert, update on public.shop_wall_art_designs to service_role;

-- 2. Variants: design × size, each its own shop product -----------------------------------------
create table if not exists public.shop_wall_art_variants (
  product_slug text primary key references public.shop_products(slug) on update restrict on delete restrict,
  design_slug text not null references public.shop_wall_art_designs(slug) on delete restrict,
  size text not null check (size in ('12x16', '12x18', '16x20', '18x24', '24x32', '24x36')),
  sku text not null unique check (sku ~ '^OMC-[A-Z0-9]{2,8}-WOOD-[0-9]{2}X[0-9]{2}$'),
  -- the owner's choice: is this size sold for this design
  offered boolean not null default false,
  master_path text,
  -- the APPROVED production file; must equal shop_gelato_products.storage_object_path
  production_path text check (production_path is null or production_path ~ '^(family-definition|wall-art/[a-z0-9-]+)/production/[a-z0-9x-]+-v[0-9]{1,3}\.pdf$'),
  etsy_price_cents integer check (etsy_price_cents is null or etsy_price_cents between 1000 and 100000),
  updated_at timestamptz not null default now(),
  unique (design_slug, size),
  check (product_slug = design_slug || '-wood-' || size)
);
alter table public.shop_wall_art_variants enable row level security;
revoke all on public.shop_wall_art_variants from anon, authenticated;
grant select, insert, update on public.shop_wall_art_variants to service_role;

-- 3. Uploaded masters ----------------------------------------------------------------------------
create table if not exists public.shop_wall_art_masters (
  storage_object_path text primary key check (storage_object_path ~ '^wall-art/[a-z0-9-]+/masters/(12x16|12x18|16x20|18x24|24x32|24x36)-[0-9a-f]{12}\.(pdf|svg)$'),
  design_slug text not null references public.shop_wall_art_designs(slug),
  size text not null,
  kind text not null check (kind in ('pdf', 'svg')),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer not null,
  ok boolean not null,
  report jsonb not null,
  original_name text,
  uploaded_by uuid,
  created_at timestamptz not null default now()
);
alter table public.shop_wall_art_masters enable row level security;
revoke all on public.shop_wall_art_masters from anon, authenticated;
grant select, insert on public.shop_wall_art_masters to service_role;

-- 4. Existing wall art tables accept every design (were Family Definition-only) ----------------------
alter table public.shop_wall_art_print_files drop constraint if exists shop_wall_art_print_files_storage_object_path_check;
alter table public.shop_wall_art_print_files add constraint shop_wall_art_print_files_storage_object_path_check
  check (storage_object_path ~ '^(family-definition|wall-art/[a-z0-9-]+)/production/[a-z0-9x-]+-v[0-9]{1,3}\.pdf$');
alter table public.shop_wall_art_print_files add column if not exists design_slug text;
alter table public.shop_wall_art_print_files add column if not exists mode text;
alter table public.shop_wall_art_print_files add column if not exists approved_by uuid;
alter table public.shop_wall_art_print_files add column if not exists approved_at timestamptz;
-- the owner's on-screen preview check (ink margins, bleed) recorded at approval
alter table public.shop_wall_art_print_files add column if not exists preview_check jsonb;

alter table public.shop_wall_art_drafts drop constraint if exists shop_wall_art_drafts_reference_check;
alter table public.shop_wall_art_drafts add constraint shop_wall_art_drafts_reference_check
  check (reference ~ '^(preview-[a-z0-9-]+-wood-[0-9]{2}x[0-9]{2}(-v[0-9]{1,3})?|etsy-tx-[0-9]{1,20})$');

-- 5. Family Definition, recorded as the first design (its own page; nothing about it changes) ------
insert into public.shop_wall_art_designs (slug, product_group, sku_code, title, page_path, collection, description, details, seo_title, seo_description, background, images, status, legacy_page, attribution)
values ('family-definition', 'family-definition-wood', 'FD', 'Family Definition Framed Wall Art', '/family-definition-print', null,
  'Our black-and-white family definition print in a natural wood frame with a plexiglass front. Printed to order.',
  '{}', 'Family Definition Framed Wall Art',
  'Our black-and-white family definition print, framed in natural wood with a plexiglass front. Four sizes, printed to order, free US shipping.',
  'white', '[]', 'active', true, 'Original design attributed to Lifestyle Boss.')
on conflict (slug) do nothing;

insert into public.shop_wall_art_variants (product_slug, design_slug, size, sku, offered, master_path, production_path, etsy_price_cents)
select v.slug, 'family-definition', v.size, v.sku, true, v.master, v.production, v.etsy
  from (values
    ('family-definition-wood-12x16', '12x16', 'OMC-FD-WOOD-12X16', 'family-definition/Family-12x16.pdf', 'family-definition/production/family-definition-wood-12x16-v1.pdf', 8999),
    ('family-definition-wood-16x20', '16x20', 'OMC-FD-WOOD-16X20', 'family-definition/Family-16x20.pdf', 'family-definition/production/family-definition-wood-16x20-v1.pdf', 11499),
    ('family-definition-wood-18x24', '18x24', 'OMC-FD-WOOD-18X24', 'family-definition/Family-18x24.pdf', 'family-definition/production/family-definition-wood-18x24-v1.pdf', 13499),
    ('family-definition-wood-24x32', '24x32', 'OMC-FD-WOOD-24X32', 'family-definition/Family-24x32.pdf', 'family-definition/production/family-definition-wood-24x32-v1.pdf', 17999)
  ) as v(slug, size, sku, master, production, etsy)
  join public.shop_products p on p.slug = v.slug
on conflict (product_slug) do nothing;
update public.shop_wall_art_print_files set design_slug = 'family-definition', mode = 'trim'
 where design_slug is null and storage_object_path like 'family-definition/production/%';

-- 6. You Belong Here: an INACTIVE draft. No artwork, no images, no print files, no sales. -----------
-- Prices are the standard ladder (catalog.ts FRAMES.defaultPriceCents); stock 0 and active=false until the
-- owner approves files and switches sales on in /admin/wall-art.
insert into public.shop_wall_art_designs (slug, product_group, sku_code, title, page_path, collection, description, details, seo_title, seo_description, background, images, status)
values ('you-belong-here', 'you-belong-here-wood', 'YBH', 'You Belong Here Framed Wall Art', '/you-belong-here-wall-art', 'The Belonging Collection',
  '', '{}', null, null, 'white', '[]', 'draft')
on conflict (slug) do nothing;

insert into public.shop_products (slug, name, edition, description, details, price_cents, currency, images, active, stock, max_per_order, includes_companion, sort, ship_units, kind, files, tax_code, low_stock_threshold)
select 'you-belong-here-wood-' || s.size, 'You Belong Here Framed Wall Art', 'Natural wood frame, ' || s.label,
       'You Belong Here, printed to order and framed in natural wood with a plexiglass front.',
       array['Printed on 200 gsm matte paper', 'Natural wood frame (12 mm) with a plexiglass front', s.paper, 'Portrait', 'Free US shipping'],
       s.price, 'usd', '[]'::jsonb, false, 0, 1, false, 48, 1, 'physical', '[]', 'txcd_99999999', 1
  from (select * from (values
    (1, '12x16', '12 × 16 in', 'Paper 30 × 40 cm (about 12 × 16 in)', 7999),
    (2, '12x18', '12 × 18 in', 'Paper 30 × 45 cm (about 12 × 18 in)', 8499),
    (3, '16x20', '16 × 20 in', 'Paper 40 × 50 cm (about 16 × 20 in)', 9999),
    (4, '18x24', '18 × 24 in', 'Paper 45 × 60 cm (about 18 × 24 in)', 11999),
    (5, '24x32', '24 × 32 in', 'Paper 60 × 80 cm (about 24 × 32 in)', 15999),
    (6, '24x36', '24 × 36 in', 'Paper 60 × 90 cm (about 24 × 36 in)', 18999)) t(n, size, label, paper, price)) s
on conflict (slug) do nothing;

insert into public.shop_wall_art_variants (product_slug, design_slug, size, sku, offered, etsy_price_cents)
select 'you-belong-here-wood-' || s.size, 'you-belong-here', s.size, 'OMC-YBH-WOOD-' || upper(s.size), true, s.etsy
  from (select * from (values ('12x16', 8999), ('12x18', 9499), ('16x20', 11499), ('18x24', 13499), ('24x32', 17999), ('24x36', 21499)) t(size, etsy)) s
on conflict (product_slug) do nothing;

-- Gelato mapping: the verified frame UID for the size, DISABLED and without a file until one is approved.
insert into public.shop_gelato_products (product_id, product_uid, storage_object_path, page_count, enabled, print_file_url)
select p.id, 'framed_poster_' || m.s || '_natural-wood_wood_w12xt22-mm_plexiglass_' || m.s || '_200-gsm-80lb-uncoated_4-0_ver', null, 1, false, null
  from (select * from (values
    (1, '12x16', '300x400-mm-12x16-inch'), (2, '12x18', '300x450-mm-12x18-inch'), (3, '16x20', '400x500-mm-16x20-inch'),
    (4, '18x24', '450x600-mm-18x24-inch'), (5, '24x32', '600x800-mm-24x32-inch'), (6, '24x36', '600x900-mm-24x36-inch')) t(n, size, s)) m
  join public.shop_products p on p.slug = 'you-belong-here-wood-' || m.size
on conflict (product_id) do nothing;

-- 7. Availability: every registered variant (was a Family Definition slug pattern) -----------------
-- Auto-resume only for a design that is on sale, a size that's offered and an approved file in the mapping.
create or replace function public.shop_wall_art_record_availability(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  ok boolean;
  st public.shop_wall_art_status%rowtype;
  v record;
  changes jsonb := '[]';
begin
  for r in select * from jsonb_array_elements(p) loop
    select va.product_slug, va.offered, va.production_path, d.status, g.enabled, g.storage_object_path into v
      from public.shop_wall_art_variants va join public.shop_wall_art_designs d on d.slug = va.design_slug
      join public.shop_products sp on sp.slug = va.product_slug
      left join public.shop_gelato_products g on g.product_id = sp.id
     where va.product_slug = r ->> 'slug';
    if not found then continue; end if;
    ok := (r ->> 'stock_status') = 'in-stock' and coalesce((r ->> 'us_supported')::boolean, false) and r ->> 'error' is null;
    insert into public.shop_wall_art_status (product_slug, gelato_stock_status, gelato_us_supported, availability_error, checked_at)
    values (r ->> 'slug', coalesce(r ->> 'stock_status', 'unknown'), coalesce((r ->> 'us_supported')::boolean, false), r ->> 'error', now())
    on conflict (product_slug) do update set gelato_stock_status = excluded.gelato_stock_status,
      gelato_us_supported = excluded.gelato_us_supported, availability_error = excluded.availability_error, checked_at = now()
    returning * into st;
    if not ok then
      update public.shop_products set active = false, updated_at = now() where slug = st.product_slug and active;
      if found then
        update public.shop_wall_art_status set auto_paused = true where product_slug = st.product_slug;
        changes := changes || jsonb_build_object('slug', st.product_slug, 'change', 'paused');
      end if;
    elsif st.auto_paused then
      if v.status = 'active' and v.offered and v.enabled and v.production_path is not null and v.storage_object_path = v.production_path then
        update public.shop_products set active = true, updated_at = now() where slug = st.product_slug and not active;
        changes := changes || jsonb_build_object('slug', st.product_slug, 'change', 'resumed');
      end if;
      update public.shop_wall_art_status set auto_paused = false where product_slug = st.product_slug;
    end if;
  end loop;
  return changes;
end $$;
revoke all on function public.shop_wall_art_record_availability(jsonb) from public, anon, authenticated;
grant execute on function public.shop_wall_art_record_availability(jsonb) to service_role;

-- 8. Approving a production file points the variant AND the Gelato mapping at it, in one transaction --
create or replace function public.shop_wall_art_approve_file(p_path text, p_user uuid, p_check jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f public.shop_wall_art_print_files%rowtype;
  va public.shop_wall_art_variants%rowtype;
begin
  select * into f from public.shop_wall_art_print_files where storage_object_path = p_path for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'file_not_found'); end if;
  select * into va from public.shop_wall_art_variants where product_slug = f.product_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'variant_not_found'); end if;
  -- the file must be this variant's own (design and size), never another design's
  if f.design_slug is distinct from va.design_slug or p_path !~ ('^wall-art/' || va.design_slug || '/production/' || va.product_slug || '-v[0-9]{1,3}\.pdf$') then
    return jsonb_build_object('ok', false, 'error', 'file_not_for_variant');
  end if;
  update public.shop_wall_art_print_files set approved = true, approved_by = p_user, approved_at = now(), preview_check = p_check, approved_note = p_note
   where storage_object_path = p_path;
  update public.shop_wall_art_variants set production_path = p_path, updated_at = now() where product_slug = va.product_slug;
  update public.shop_gelato_products g set storage_object_path = p_path, enabled = true, print_file_url = null, updated_at = now()
    from public.shop_products p where p.id = g.product_id and p.slug = va.product_slug;
  if not found then raise exception 'gelato_mapping_missing'; end if;
  return jsonb_build_object('ok', true, 'product_slug', va.product_slug, 'path', p_path);
end $$;
revoke all on function public.shop_wall_art_approve_file(text, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.shop_wall_art_approve_file(text, uuid, jsonb, text) to service_role;

-- 9. Sales on/off for a whole design: only offered sizes with an approved, mapped file go on sale ----
create or replace function public.shop_wall_art_set_sales(p_design text, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.shop_wall_art_designs%rowtype; n int;
begin
  select * into d from public.shop_wall_art_designs where slug = p_design for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'design_not_found'); end if;
  if not p_on then
    update public.shop_products p set active = false, updated_at = now()
      from public.shop_wall_art_variants va where va.product_slug = p.slug and va.design_slug = p_design and p.active;
    get diagnostics n = row_count;
    update public.shop_wall_art_designs set status = case when status = 'draft' then 'draft' else 'paused' end, updated_at = now() where slug = p_design;
    return jsonb_build_object('ok', true, 'deactivated', n);
  end if;
  update public.shop_products p set active = (va.offered and va.production_path is not null and g.enabled and g.storage_object_path = va.production_path), updated_at = now()
    from public.shop_wall_art_variants va, public.shop_gelato_products g
   where va.product_slug = p.slug and va.design_slug = p_design and g.product_id = p.id;
  select count(*) into n from public.shop_products p join public.shop_wall_art_variants va on va.product_slug = p.slug where va.design_slug = p_design and p.active;
  if n = 0 then raise exception 'no_sellable_size'; end if;
  update public.shop_wall_art_designs set status = 'active', updated_at = now() where slug = p_design;
  return jsonb_build_object('ok', true, 'activated', n);
end $$;
revoke all on function public.shop_wall_art_set_sales(text, boolean) from public, anon, authenticated;
grant execute on function public.shop_wall_art_set_sales(text, boolean) to service_role;

-- 10. Public, read-only: designs on sale (or paused, so their pages stay up) and the sizes on sale (website build, Pinterest feed) -------------
-- No UIDs, file paths, stock counts or drafts.
create or replace function public.shop_wall_art_public_designs()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', d.slug, 'title', d.title, 'page_path', d.page_path, 'collection', d.collection, 'description', d.description,
    'story', d.story, 'details', to_jsonb(d.details), 'seo_title', d.seo_title, 'seo_description', d.seo_description,
    'images', d.images, 'legacy_page', d.legacy_page, 'attribution', d.attribution, 'updated_at', d.updated_at,
    'sizes', (select coalesce(jsonb_agg(jsonb_build_object('size', va.size, 'product_slug', va.product_slug, 'price_cents', p.price_cents,
                'available', p.active and p.stock > 0) order by p.price_cents), '[]')
                from public.shop_wall_art_variants va join public.shop_products p on p.slug = va.product_slug
               where va.design_slug = d.slug and va.offered and p.active)
  ) order by d.created_at), '[]')
  from public.shop_wall_art_designs d where d.status in ('active', 'paused');
$$;
revoke all on function public.shop_wall_art_public_designs() from public;
grant execute on function public.shop_wall_art_public_designs() to anon, authenticated, service_role;

-- 11. Creating a design from /admin/wall-art: design + six inactive products + variants + DISABLED mappings,
-- all or nothing. Sizes, UIDs and default prices come from catalog.ts (passed in by shop-wall-art-admin).
create or replace function public.shop_wall_art_create_design(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s jsonb;
  d text := p ->> 'slug';
  ps text;
  pid uuid;
begin
  insert into public.shop_wall_art_designs (slug, product_group, sku_code, title, page_path, collection, description, story, details,
    seo_title, seo_description, background, attribution, images, status)
  values (d, d || '-wood', p ->> 'sku_code', p ->> 'title', '/' || d || '-wall-art', p ->> 'collection', coalesce(p ->> 'description', ''), p ->> 'story',
    coalesce(array(select jsonb_array_elements_text(p -> 'details')), '{}'), p ->> 'seo_title', p ->> 'seo_description',
    coalesce(p ->> 'background', 'white'), p ->> 'attribution', '[]', 'draft');
  for s in select * from jsonb_array_elements(p -> 'sizes') loop
    ps := d || '-wood-' || (s ->> 'size');
    insert into public.shop_products (slug, name, edition, description, details, price_cents, currency, images, active, stock, max_per_order,
      includes_companion, sort, ship_units, kind, files, tax_code, low_stock_threshold)
    values (ps, p ->> 'title', 'Natural wood frame, ' || (s ->> 'label'),
      coalesce(p ->> 'artwork_name', p ->> 'title') || ', printed to order and framed in natural wood with a plexiglass front.',
      array['Printed on 200 gsm matte paper', 'Natural wood frame (12 mm) with a plexiglass front', s ->> 'paper', 'Portrait', 'Free US shipping'],
      (s ->> 'price_cents')::int, 'usd', '[]', false, 0, 1, false, 48, 1, 'physical', '[]', 'txcd_99999999', 1)
    returning id into pid;
    insert into public.shop_gelato_products (product_id, product_uid, storage_object_path, page_count, enabled, print_file_url)
    values (pid, s ->> 'uid', null, 1, false, null);
    insert into public.shop_wall_art_variants (product_slug, design_slug, size, sku, offered, etsy_price_cents)
    values (ps, d, s ->> 'size', 'OMC-' || (p ->> 'sku_code') || '-WOOD-' || upper(s ->> 'size'), true, (s ->> 'etsy_price_cents')::int);
  end loop;
  return jsonb_build_object('ok', true, 'slug', d);
end $$;
revoke all on function public.shop_wall_art_create_design(jsonb) from public, anon, authenticated;
grant execute on function public.shop_wall_art_create_design(jsonb) to service_role;

-- 12. Public bucket for product and lifestyle photos (website, Pinterest). Uploaded only through
-- one-time signed URLs minted by shop-wall-art-admin; no anon/authenticated write policies exist.
-- Print files stay in the PRIVATE gelato-print-files bucket.
-- Guarded: test databases without Supabase Storage (scripts/test-household-sql.sh) skip it.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('wall-art-images', 'wall-art-images', true, 8388608, array['image/jpeg', 'image/webp', 'image/png'])
    on conflict (id) do nothing;
  end if;
end $$;
