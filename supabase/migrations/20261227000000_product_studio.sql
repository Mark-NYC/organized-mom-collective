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
  listing_id text not null references public.shop_etsy_listings(listing_id),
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

do $$
declare t text;
begin
  foreach t in array array['studio_designs', 'studio_design_versions', 'studio_files', 'studio_fulfillment', 'studio_etsy_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
revoke all on function public.studio_fulfillment_claim(text, text, text, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.studio_fulfillment_claim(text, text, text, text, integer, text, uuid) to service_role;
revoke all on function public.studio_fulfillment_finish(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.studio_fulfillment_finish(text, text, text, text, text) to service_role;
