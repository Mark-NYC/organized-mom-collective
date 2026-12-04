-- Product Studio: one data model for every new design (docs/shop/PRODUCT_STUDIO.md). Runs after
-- 20261226010000_shop_our_children_etsy.sql. Additive and safe to re-run.
--
-- NOTHING HERE TURNS ON SELLING, ETSY WRITES OR FULFILLMENT:
--   * new tables are service-role only (RLS on, no anon/authenticated grants);
--   * studio products are created inactive with zero order cap and disabled variant mappings by the
--     studio-admin function, never by this migration;
--   * shop_create_personalized_order is re-created with ONE change: its hard-coded slug list becomes the
--     shop_personalized_products registry, seeded with exactly the two slugs it accepted before. Every other
--     line is copied from 20261226000000_shop_our_children.sql (tests/studio-sql.test.ts diffs them).

-- ------------------------------------------------------------------ personalized checkout registry

create table if not exists public.shop_personalized_products (
  slug text primary key references public.shop_products(slug) on update restrict on delete restrict,
  source text not null check (source in ('legacy', 'studio')),
  registered_at timestamptz not null default now()
);
alter table public.shop_personalized_products enable row level security;
revoke all on public.shop_personalized_products from public, anon, authenticated;
grant select, insert on public.shop_personalized_products to service_role;
insert into public.shop_personalized_products (slug, source)
select slug, 'legacy' from public.shop_products where slug in ('family-house-rules', 'our-children')
on conflict (slug) do nothing;

-- ------------------------------------------------------------------ personalized checkout (one change: the registry)

create or replace function public.shop_create_personalized_order(
  p_product_slug text, p_variant_key text, p_personalization jsonb, p_client text, p_preview boolean,
  p_livemode boolean, p_public_allowed boolean, p_available boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.shop_settings%rowtype;
  p public.shop_products%rowtype;
  v public.shop_product_variants%rowtype;
  order_id uuid := gen_random_uuid();
  client_key text;
  line_name text;
begin
  if p_product_slug is null or not exists (select 1 from public.shop_personalized_products r where r.slug = p_product_slug) then raise exception 'invalid_cart'; end if;
  select * into s from public.shop_settings;
  if s.checkout_mode = 'off'
     or (s.checkout_mode = 'preview' and (not coalesce(p_preview, false) or coalesce(p_livemode, true)))
     or (s.checkout_mode = 'live' and not coalesce(p_public_allowed, false)) then
    raise exception 'checkout_closed';
  end if;
  if coalesce(p_livemode, true) and (not s.tax_reviewed or s.tax_mode = 'manual') then
    raise exception 'tax_not_configured';
  end if;
  if p_personalization is null or jsonb_typeof(p_personalization) <> 'object'
     or coalesce(p_personalization ->> 'design_version', '') = '' then
    raise exception 'invalid_cart';
  end if;

  client_key := encode(extensions.digest(coalesce(p_client, 'unknown') || current_date::text || (select salt from public.shop_secret), 'sha256'), 'hex');
  if not public.shop_allow(client_key, 'checkout', s.max_checkouts_per_hour, interval '1 hour') then
    raise exception 'rate_limited';
  end if;
  perform public.shop_release_stale();

  select v2.* into v from public.shop_product_variants v2 join public.shop_products p2 on p2.id = v2.product_id
   where p2.slug = p_product_slug and v2.variant_key = p_variant_key;
  if not found or not v.enabled
     or not exists (select 1 from public.shop_products p3 where p3.id = v.product_id and p3.active) then
    raise exception 'unavailable:%', p_product_slug;
  end if;
  if not coalesce(p_available, false) or not public.shop_variant_available(v) then
    raise exception 'sold_out:%', p_product_slug;
  end if;

  update public.shop_products set stock = stock - 1, updated_at = now()
   where id = v.product_id and active and stock >= 1
   returning * into p;
  if not found then
    raise exception 'sold_out:%', p_product_slug;
  end if;

  line_name := p.name || ' (' || coalesce(v.label, v.variant_key) || ')';
  insert into public.shop_orders (id, subtotal_cents, reservation_expires_at, digital)
  values (order_id, v.price_cents, now() + make_interval(mins => s.checkout_minutes + 10), false);
  insert into public.shop_order_items (order_id, product_id, product_slug, product_name, unit_price_cents, quantity, variant_id, personalization)
  values (order_id, p.id, p.slug, line_name, v.price_cents, 1, v.id, p_personalization);
  perform public.shop_event(order_id, 'checkout_started', jsonb_build_object('subtotal_cents', v.price_cents, 'variant', v.variant_key, 'personalized', true));

  return jsonb_build_object(
    'order_id', order_id, 'digital', false, 'subtotal_cents', v.price_cents,
    'checkout_minutes', s.checkout_minutes, 'tax_mode', s.tax_mode, 'product_tax_code', s.product_tax_code,
    'items', jsonb_build_array(jsonb_build_object(
      'product_id', p.id, 'slug', p.slug, 'name', line_name, 'edition', null, 'description', p.description,
      'unit_price_cents', v.price_cents, 'quantity', 1, 'image', p.images -> 0 ->> 'src',
      'kind', p.kind, 'tax_code', coalesce(p.tax_code, s.product_tax_code))),
    'shipping_rates', jsonb_build_array(jsonb_build_object(
      'id', 'personalized-included', 'label', 'US shipping (included)', 'amount_cents', 0, 'min_days', null, 'max_days', null)),
    'tax_rates', coalesce((select jsonb_agg(to_jsonb(t) order by t.state)
                             from public.shop_tax_rates t where t.active and s.tax_mode = 'manual'), '[]'));
end $$;
revoke all on function public.shop_create_personalized_order(text, text, jsonb, text, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.shop_create_personalized_order(text, text, jsonb, text, boolean, boolean, boolean, boolean) to service_role;

-- ------------------------------------------------------------------ designs and immutable versions

create table if not exists public.studio_designs (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+){0,7}$'),
  sku_code text not null unique check (sku_code ~ '^[A-Z0-9]{2,8}$'),
  title text not null check (length(title) between 3 and 80),
  collection text,
  engine text not null check (engine ~ '^[a-z-]+@[0-9]+$'),
  line text not null check (line ~ '^[a-z0-9-]+$'),
  status text not null default 'draft' check (status in ('draft', 'approved', 'active', 'paused', 'retired')),
  -- The version the website/Etsy sell now. New versions never change it until the owner approves them.
  live_version integer,
  offers jsonb not null default '[]'::jsonb,
  listing jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A studio slug or SKU code may not collide with the static wall-art catalog.
create or replace function public.studio_design_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.shop_wall_art_designs w where w.slug = new.slug or w.sku_code = new.sku_code) then
    raise exception 'studio_slug_or_sku_taken';
  end if;
  if tg_op = 'UPDATE' and (new.slug <> old.slug or new.sku_code <> old.sku_code or new.engine <> old.engine or new.line <> old.line) then
    raise exception 'studio_identity_immutable';
  end if;
  if new.live_version is not null and not exists (
    select 1 from public.studio_design_versions v where v.design_slug = new.slug and v.version = new.live_version and v.approved_at is not null) then
    raise exception 'studio_live_version_not_approved';
  end if;
  new.updated_at := now();
  return new;
end $$;

create table if not exists public.studio_design_versions (
  design_slug text not null references public.studio_designs(slug) on update restrict on delete restrict,
  version integer not null check (version between 1 and 9999),
  engine text not null,
  config jsonb not null,
  config_sha256 text not null check (config_sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid,
  created_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  primary key (design_slug, version),
  unique (design_slug, config_sha256)
);

-- Versions are append-only: config, engine and hash never change; approval can be set once, never undone.
create or replace function public.studio_version_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'studio_version_immutable'; end if;
  if new.config is distinct from old.config or new.engine is distinct from old.engine or new.config_sha256 is distinct from old.config_sha256
     or new.design_slug is distinct from old.design_slug or new.version is distinct from old.version then
    raise exception 'studio_version_immutable';
  end if;
  if old.approved_at is not null and (new.approved_at is distinct from old.approved_at or new.approved_by is distinct from old.approved_by) then
    raise exception 'studio_version_immutable';
  end if;
  return new;
end $$;
drop trigger if exists studio_version_immutable on public.studio_design_versions;
create trigger studio_version_immutable before update or delete on public.studio_design_versions
  for each row execute function public.studio_version_immutable();

drop trigger if exists studio_design_guard on public.studio_designs;
create trigger studio_design_guard before insert or update on public.studio_designs
  for each row execute function public.studio_design_guard();

-- ------------------------------------------------------------------ production files

create table if not exists public.studio_files (
  storage_object_path text primary key check (storage_object_path ~ '^studio/[a-z0-9-]+/(v[0-9]{1,4}/[0-9x]+|orders/[0-9a-z-]{1,64})-[0-9a-f]{12}\.pdf$'),
  design_slug text not null,
  version integer not null,
  size text not null,
  kind text not null check (kind in ('static', 'order', 'proof')),
  -- channel:external reference of the order line a personalized file belongs to (null for static files)
  order_ref text,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  foreign key (design_slug, version) references public.studio_design_versions(design_slug, version),
  check (substr(storage_object_path, length(storage_object_path) - 15, 12) = substr(sha256, 1, 12)),
  check ((kind = 'static') = (order_ref is null))
);
create or replace function public.studio_file_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'studio_file_immutable'; end if;
  if (new.storage_object_path, new.design_slug, new.version, new.size, new.kind, new.order_ref, new.sha256)
     is distinct from (old.storage_object_path, old.design_slug, old.version, old.size, old.kind, old.order_ref, old.sha256)
     or (old.approved_at is not null and new.approved_at is distinct from old.approved_at) then
    raise exception 'studio_file_immutable';
  end if;
  return new;
end $$;
drop trigger if exists studio_file_immutable on public.studio_files;
create trigger studio_file_immutable before update or delete on public.studio_files
  for each row execute function public.studio_file_immutable();

-- ------------------------------------------------------------------ one fulfillment ledger

create table if not exists public.studio_fulfillment (
  channel text not null check (channel in ('website', 'etsy', 'sample')),
  external_ref text not null check (external_ref ~ '^[0-9a-z-]{1,64}$'),
  product_slug text not null,
  design_slug text not null,
  design_version integer not null,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  state text not null default 'claimed' check (state in ('claimed', 'drafted', 'failed', 'uncertain')),
  gelato_order_id text,
  error_code text,
  claimed_by uuid,
  claimed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (channel, external_ref),
  foreign key (design_slug, design_version) references public.studio_design_versions(design_slug, version)
);

-- Exactly one caller claims a line. Also refuses lines the older per-product ledgers already sent, so the
-- same order can't reach Gelato through two systems. Claims are never deleted (reconcile 'uncertain' by hand).
create or replace function public.studio_fulfillment_claim(
  p_channel text, p_ref text, p_product text, p_design text, p_version integer, p_sha text, p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_channel = 'website' and exists (
    select 1 from public.shop_order_items i join public.shop_gelato_orders g on g.order_id = i.order_id where i.id::text = p_ref) then
    return false;
  end if;
  if p_channel = 'etsy' and (
       exists (select 1 from public.shop_etsy_house_rules_orders o where o.transaction_id = p_ref)
    or exists (select 1 from public.shop_etsy_our_children_orders o where o.transaction_id = p_ref)
    or exists (select 1 from public.shop_etsy_wall_art_orders o where o.transaction_id = p_ref)) then
    return false;
  end if;
  if not exists (select 1 from public.studio_design_versions v where v.design_slug = p_design and v.version = p_version and v.approved_at is not null) then
    raise exception 'studio_version_not_approved';
  end if;
  insert into public.studio_fulfillment (channel, external_ref, product_slug, design_slug, design_version, file_sha256, claimed_by)
  values (p_channel, p_ref, p_product, p_design, p_version, p_sha, p_user)
  on conflict (channel, external_ref) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.studio_fulfillment_finish(p_channel text, p_ref text, p_state text, p_gelato text, p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_state not in ('drafted', 'failed', 'uncertain') then raise exception 'studio_bad_state'; end if;
  update public.studio_fulfillment set state = p_state, gelato_order_id = p_gelato, error_code = p_code, updated_at = now()
   where channel = p_channel and external_ref = p_ref and state = 'claimed';
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.studio_fulfillment_no_delete()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'studio_fulfillment_append_only'; end $$;
drop trigger if exists studio_fulfillment_no_delete on public.studio_fulfillment;
create trigger studio_fulfillment_no_delete before delete on public.studio_fulfillment
  for each row execute function public.studio_fulfillment_no_delete();

-- ------------------------------------------------------------------ Etsy orders for studio listings (read-only import)

create table if not exists public.studio_etsy_orders (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,20}$'),
  receipt_id text not null check (receipt_id ~ '^[0-9]{1,20}$'),
  listing_id text not null,
  product_slug text,
  design_slug text,
  design_version integer,
  quantity integer not null check (quantity between 1 and 20),
  -- What the buyer paid per item on Etsy (transaction price), for the margin check at draft time.
  unit_price_cents integer check (unit_price_cents is null or unit_price_cents > 0),
  status text not null default 'review' check (status in ('review', 'ready', 'drafted', 'failed', 'uncertain', 'cancelled')),
  personalization jsonb,
  problems text[] not null default '{}',
  recipient jsonb,
  revision uuid not null default gen_random_uuid(),
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ Etsy: template, images, batches, listings

-- The live listing whose shop fields (who made, taxonomy, shipping, returns, processing profile, production
-- partner, Size property) studio drafts copy. Read from Etsy by studio-admin; one row.
create table if not exists public.studio_etsy_settings (
  id boolean primary key default true check (id),
  template_listing_id text check (template_listing_id ~ '^[0-9]{1,20}$'),
  template jsonb,
  template_read_at timestamptz,
  updated_by uuid
);

-- Listing images rendered from the approved version (exact framed mockups and licensed lifestyle scenes),
-- stored privately in studio-assets. Insert-only: a new design version gets new images.
create table if not exists public.studio_listing_images (
  design_slug text not null,
  version integer not null,
  rank integer not null check (rank between 1 and 10),
  storage_path text not null unique check (storage_path ~ '^listing/[a-z0-9-]+/v[0-9]{1,4}/[0-9]{1,2}-[0-9a-f]{12}\.(png|jpg)$'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('hero', 'closeup', 'size', 'finish', 'personalization', 'lifestyle')),
  alt_text text not null check (length(alt_text) between 1 and 500),
  width integer not null check (width between 1000 and 4000),
  height integer not null check (height between 1000 and 4000),
  scene_key text,
  created_at timestamptz not null default now(),
  primary key (design_slug, version, rank),
  foreign key (design_slug, version) references public.studio_design_versions(design_slug, version)
);
create or replace function public.studio_listing_image_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'studio_listing_image_immutable'; end $$;
drop trigger if exists studio_listing_image_immutable on public.studio_listing_images;
create trigger studio_listing_image_immutable before update or delete on public.studio_listing_images
  for each row execute function public.studio_listing_image_immutable();

-- A batch of design versions the owner approved for Etsy DRAFT creation. Approval is a separate, later act
-- than proposing, and can't be changed or reused for other designs.
create table if not exists public.studio_etsy_batches (
  id uuid primary key default gen_random_uuid(),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 25),
  proposed_by uuid,
  proposed_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz
);
create or replace function public.studio_etsy_batch_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.items is distinct from old.items or new.id is distinct from old.id
     or (old.approved_at is not null and (new.approved_at is distinct from old.approved_at or new.approved_by is distinct from old.approved_by)) then
    raise exception 'studio_etsy_batch_immutable';
  end if;
  return new;
end $$;
drop trigger if exists studio_etsy_batch_guard on public.studio_etsy_batches;
create trigger studio_etsy_batch_guard before update or delete on public.studio_etsy_batches
  for each row execute function public.studio_etsy_batch_guard();

-- One Etsy listing per design version, claimed BEFORE any Etsy call (no duplicate drafts on a retry).
-- A listing id can't also be a legacy product's listing, so the two Etsy importers never see the same orders.
create table if not exists public.studio_etsy_listings (
  design_slug text not null,
  version integer not null,
  batch_id uuid not null references public.studio_etsy_batches(id),
  listing_id text unique check (listing_id ~ '^[0-9]{1,20}$'),
  state text not null default 'creating' check (state in ('creating', 'draft', 'failed', 'uncertain', 'published', 'retired')),
  step text,
  error_code text,
  questions jsonb,
  sizes jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (design_slug, version),
  foreign key (design_slug, version) references public.studio_design_versions(design_slug, version)
);
create or replace function public.studio_etsy_listing_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'studio_etsy_listing_append_only'; end if;
  if new.listing_id is not null and exists (select 1 from public.shop_etsy_listings l where l.listing_id = new.listing_id) then
    raise exception 'studio_etsy_listing_is_legacy';
  end if;
  if tg_op = 'UPDATE' and (new.design_slug, new.version, new.batch_id) is distinct from (old.design_slug, old.version, old.batch_id) then
    raise exception 'studio_etsy_listing_immutable';
  end if;
  if tg_op = 'UPDATE' and old.listing_id is not null and new.listing_id is distinct from old.listing_id then
    raise exception 'studio_etsy_listing_immutable';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists studio_etsy_listing_guard on public.studio_etsy_listings;
create trigger studio_etsy_listing_guard before insert or update or delete on public.studio_etsy_listings
  for each row execute function public.studio_etsy_listing_guard();

-- Imported studio Etsy orders: insert-once (the importer never overwrites), only for studio listings, never for a
-- transaction an older importer already holds.
create or replace function public.studio_etsy_order_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.studio_etsy_listings l where l.listing_id = new.listing_id) then
    raise exception 'studio_etsy_order_unknown_listing';
  end if;
  if exists (select 1 from public.shop_etsy_house_rules_orders o where o.transaction_id = new.transaction_id)
     or exists (select 1 from public.shop_etsy_our_children_orders o where o.transaction_id = new.transaction_id)
     or exists (select 1 from public.shop_etsy_wall_art_orders o where o.transaction_id = new.transaction_id) then
    raise exception 'studio_etsy_order_is_legacy';
  end if;
  return new;
end $$;
drop trigger if exists studio_etsy_order_guard on public.studio_etsy_orders;
create trigger studio_etsy_order_guard before insert on public.studio_etsy_orders
  for each row execute function public.studio_etsy_order_guard();

-- ------------------------------------------------------------------ storefront (public, read-only)

-- What the website may show: designs whose shop product is active with at least one enabled size, at their
-- LIVE approved version, with the enabled sizes and their current prices. No costs, files or Gelato ids.
create or replace function public.studio_public_designs()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', d.slug, 'title', d.title, 'collection', d.collection, 'engine', v.engine, 'line', d.line,
      'design_version', d.slug || '@' || v.version, 'config_sha256', v.config_sha256, 'config', v.config,
      'story', d.listing ->> 'story', 'listing', d.listing,
      'sizes', (select jsonb_agg(jsonb_build_object('size', pv.size, 'variant_key', pv.variant_key, 'price_cents', pv.price_cents) order by pv.sort)
                  from public.shop_product_variants pv where pv.product_id = p.id and pv.enabled))
    order by d.slug), '[]'::jsonb)
  from public.studio_designs d
  join public.shop_products p on p.slug = d.slug and p.active
  join public.studio_design_versions v on v.design_slug = d.slug and v.version = d.live_version and v.approved_at is not null
  where exists (select 1 from public.shop_product_variants pv where pv.product_id = p.id and pv.enabled);
$$;
revoke all on function public.studio_public_designs() from public;
grant execute on function public.studio_public_designs() to anon, authenticated, service_role;

-- ------------------------------------------------------------------ checkout guard for studio products

-- A studio line must carry a variant and a personalization snapshot naming the LIVE approved version and
-- its hash, so the generic /checkout can't sell it and a stale page can't sell a superseded version.
create or replace function public.studio_line_guard()
returns trigger language plpgsql set search_path = '' as $$
declare d public.studio_designs%rowtype;
begin
  select * into d from public.studio_designs where slug = new.product_slug;
  if not found then return new; end if;
  if new.variant_id is null or new.personalization is null
     or not exists (select 1 from public.studio_design_versions v
                     where v.design_slug = d.slug and v.version = d.live_version and v.approved_at is not null
                       and new.personalization ->> 'design_version' = d.slug || '@' || v.version
                       and new.personalization ->> 'config_sha256' = v.config_sha256) then
    raise exception 'unavailable:%', new.product_slug;
  end if;
  return new;
end $$;
drop trigger if exists studio_line_guard on public.shop_order_items;
create trigger studio_line_guard before insert on public.shop_order_items
  for each row execute function public.studio_line_guard();

-- ------------------------------------------------------------------ price floors (docs/shop/PRODUCT_STUDIO.md → Pricing)

-- One row per studio variant, written by provisioning from the pricing policy (15 % contribution floor at the
-- verified landed cost). A studio variant's website price can never be set below it, from any tool.
create table if not exists public.studio_price_floors (
  product_id uuid not null references public.shop_products(id) on delete restrict,
  variant_key text not null,
  min_price_cents integer not null check (min_price_cents > 0),
  basis jsonb not null,
  computed_at timestamptz not null default now(),
  primary key (product_id, variant_key)
);
create or replace function public.studio_variant_price_guard()
returns trigger language plpgsql set search_path = '' as $$
declare floor_cents integer;
begin
  if not exists (select 1 from public.shop_products p join public.studio_designs d on d.slug = p.slug where p.id = new.product_id) then
    return new;
  end if;
  select f.min_price_cents into floor_cents from public.studio_price_floors f where f.product_id = new.product_id and f.variant_key = new.variant_key;
  if floor_cents is null then raise exception 'studio_price_floor_missing:%', new.variant_key; end if;
  if new.price_cents < floor_cents then raise exception 'studio_price_below_floor:%:%', new.variant_key, floor_cents; end if;
  return new;
end $$;
drop trigger if exists studio_variant_price_guard on public.shop_product_variants;
create trigger studio_variant_price_guard before insert or update on public.shop_product_variants
  for each row execute function public.studio_variant_price_guard();

-- ------------------------------------------------------------------ asset registry (studio/registry.ts)

-- Every reusable input of a listing or print file, with its license. Files live in the private bucket
-- studio-assets (fonts: in the repository, public/fonts). Approved assets are immutable; retire, never delete.
create table if not exists public.studio_assets (
  kind text not null check (kind in ('font', 'artwork', 'frame_mockup', 'lifestyle_photo')),
  key text not null check (key ~ '^[a-z0-9-]+(/[a-z0-9-]+){0,3}$'),
  storage_path text unique,
  repo_path text,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  media_type text not null,
  license_kind text not null check (license_kind in ('original', 'licensed', 'ofl', 'public_domain')),
  license_source text not null check (length(btrim(license_source)) > 0),
  license_proof text not null check (length(btrim(license_proof)) > 0),
  licensed_uses text[] not null check (cardinality(licensed_uses) > 0 and licensed_uses <@ array['print', 'listing', 'website', 'pinterest']),
  attribution text,
  restrictions text,
  meta jsonb not null default '{}'::jsonb,
  registered_by uuid,
  registered_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  retired_at timestamptz,
  primary key (kind, key),
  check ((storage_path is null) <> (repo_path is null)),
  check (storage_path is null or substr(storage_path, length(storage_path) - position('.' in reverse(storage_path)) - 11, 12) = substr(sha256, 1, 12))
);
create or replace function public.studio_asset_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'studio_asset_immutable'; end if;
  if (new.kind, new.key, new.storage_path, new.repo_path, new.sha256, new.media_type, new.license_kind, new.license_source, new.license_proof, new.licensed_uses)
     is distinct from (old.kind, old.key, old.storage_path, old.repo_path, old.sha256, old.media_type, old.license_kind, old.license_source, old.license_proof, old.licensed_uses)
     or (old.approved_at is not null and (new.approved_at is distinct from old.approved_at or new.meta is distinct from old.meta))
     or (old.retired_at is not null and new.retired_at is distinct from old.retired_at) then
    raise exception 'studio_asset_immutable';
  end if;
  return new;
end $$;
drop trigger if exists studio_asset_immutable on public.studio_assets;
create trigger studio_asset_immutable before update or delete on public.studio_assets
  for each row execute function public.studio_asset_immutable();

-- Which design versions use which assets, for what: a license problem traces to every listing it touches.
create table if not exists public.studio_asset_uses (
  kind text not null,
  key text not null,
  design_slug text not null,
  version integer not null,
  use text not null check (use in ('print', 'listing', 'website', 'pinterest')),
  recorded_at timestamptz not null default now(),
  primary key (kind, key, design_slug, version, use),
  foreign key (kind, key) references public.studio_assets(kind, key),
  foreign key (design_slug, version) references public.studio_design_versions(design_slug, version)
);

-- The fonts already printing on live products: OFL 1.1 files committed with their license texts.
insert into public.studio_assets (kind, key, repo_path, sha256, media_type, license_kind, license_source, license_proof, licensed_uses, meta, approved_at)
select 'font', k, path, sha, 'font/ttf', 'ofl', family || ' (SIL Open Font License 1.1)', lic, array['print', 'listing', 'website', 'pinterest'],
       jsonb_build_object('family', family, 'style', style), now()
  from (values
  ('public/fonts/family-values/allura.ttf', 'allura', 'a6c6ffbf526617868b9f7e2562a0ea0ba247e1147be27fdefc016e52b29d8e78', 'Allura', 'script', 'public/fonts/family-values/OFL-allura.txt'),
  ('public/fonts/family-values/great-vibes.ttf', 'great-vibes', 'ca6ffa226e541d586ac032a7542c27b4d45522681dce1790fc4789b68801f6c5', 'Great Vibes', 'script', 'public/fonts/family-values/OFL-greatvibes.txt'),
  ('public/fonts/family-values/parisienne.ttf', 'parisienne', '2f4c57926bf3f23dad5319487ed5f553451e8a1772b212f0736231f52124053b', 'Parisienne', 'script', 'public/fonts/family-values/OFL-parisienne.txt'),
  ('public/fonts/family-values/dancing-script.ttf', 'dancing-script', 'db13ec3bebb50fc671937cfcf77060ea06d6526186a0910791243e89989c7eeb', 'Dancing Script', 'script', 'public/fonts/family-values/OFL-dancingscript.txt'),
  ('public/fonts/family-values/cormorant-garamond.ttf', 'cormorant-garamond', 'f36955bf684bc3e46d70a609fa59fec9bcac68994aa43761f15b1174d7b53ed6', 'Cormorant Garamond', 'serif', 'public/fonts/family-values/OFL-cormorantgaramond.txt'),
  ('public/fonts/family-values/libre-baskerville.ttf', 'libre-baskerville', '85e2c6177bc9398b028923413204ff26c1425ff6959d29bd2655fbbd5f3ae24b', 'Libre Baskerville', 'serif', 'public/fonts/family-values/OFL-librebaskerville.txt'),
  ('public/fonts/family-values/lora.ttf', 'lora', '74adec77a9b5faa774c8b227ca2833659af72ecb782e8e855aabc53c370695f6', 'Lora', 'serif', 'public/fonts/family-values/OFL-lora.txt'),
  ('public/fonts/house-rules/montserrat-400.ttf', 'montserrat-400', 'ed28f8d2d423602b68b62946cff0a8a84f8cc1de09ce2da25166d3951f4c2fae', 'Montserrat', 'sans', 'public/fonts/house-rules/OFL-montserrat.txt'),
  ('public/fonts/house-rules/montserrat-600.ttf', 'montserrat-600', '7d45ce2a058a0d303d1ac4dbd117eb087d87bd3fa64eecad6f318f58dafd2c7e', 'Montserrat SemiBold', 'sans', 'public/fonts/house-rules/OFL-montserrat.txt'),
  ('public/fonts/house-rules/barlow-condensed-500.ttf', 'barlow-condensed-500', '7651564020afbd72676a0350b60539ce821f7dfa425dfd87edb57dcd1c760870', 'Barlow Condensed Medium', 'sans', 'public/fonts/house-rules/OFL-barlowcondensed.txt'),
  ('public/fonts/our-children/allison.ttf', 'allison', '990750bc970472808cef2fceaed3424c922e781aee99e57907a68a9932d3a066', 'Allison', 'script', 'public/fonts/our-children/OFL-allison.txt')
  ) as f(path, k, sha, family, style, lic)
on conflict (kind, key) do nothing;

-- The private bucket for registered files (never public: listing images are uploaded to Etsy from here).
-- ------------------------------------------------------------------ owner sample orders

-- A test print the owner orders for themself (channel 'sample' in the ledger). Insert-only: the line can't be
-- edited after its proof is made, and it only ever becomes a Gelato DRAFT like every other line.
create table if not exists public.studio_sample_orders (
  id text primary key check (id ~ '^s-[0-9a-z-]{1,60}$'),
  design_slug text not null,
  version integer not null,
  size text not null check (size ~ '^[0-9]{1,2}x[0-9]{1,2}$'),
  product_slug text not null,
  personalization jsonb not null default '{}'::jsonb,
  recipient jsonb not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (design_slug, version) references public.studio_design_versions(design_slug, version)
);
create or replace function public.studio_sample_order_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'studio_sample_order_immutable';
end $$;
drop trigger if exists studio_sample_order_guard on public.studio_sample_orders;
create trigger studio_sample_order_guard before update or delete on public.studio_sample_orders
  for each row execute function public.studio_sample_order_guard();

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('studio-assets', 'studio-assets', false) on conflict (id) do nothing;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['studio_designs', 'studio_design_versions', 'studio_files', 'studio_fulfillment', 'studio_etsy_orders', 'studio_price_floors', 'studio_assets', 'studio_asset_uses', 'studio_etsy_settings', 'studio_listing_images', 'studio_etsy_batches', 'studio_etsy_listings', 'studio_sample_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
revoke all on function public.studio_fulfillment_claim(text, text, text, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.studio_fulfillment_claim(text, text, text, text, integer, text, uuid) to service_role;
revoke all on function public.studio_fulfillment_finish(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.studio_fulfillment_finish(text, text, text, text, text) to service_role;
