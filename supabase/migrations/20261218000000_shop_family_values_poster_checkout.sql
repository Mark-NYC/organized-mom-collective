-- Family Values Poster, phase 3: availability, checkout and draft-only fulfillment.
-- Runs after 20261217000000_shop_family_values_poster.sql. Safe to re-run.
--
-- PUBLIC PURCHASING STAYS OFF: the product remains inactive with zero stock and every variant
-- disabled. Turning it on is the owner's call after the physical samples (supabase/GELATO.md).
-- The calendar checkout (shop_create_order), stock, payment and refund functions are untouched:
-- poster orders reuse them as they are. For the poster, shop_products.stock is an owner-set cap
-- on open poster orders (print on demand has no shelf stock); it starts at 0.

-- Large size: $54.99 including US shipping (owner decision 2026-11-30).
update public.shop_product_variants v set price_cents = 5499, updated_at = now()
  from public.shop_products p
 where p.id = v.product_id and p.slug = 'family-values-poster' and v.size = '18x24' and v.price_cents <> 5499;

-- ------------------------------------------------------------------ Gelato availability

alter table public.shop_product_variants
  add column if not exists gelato_stock_status text,
  add column if not exists gelato_us_supported boolean,
  add column if not exists availability_checked_at timestamptz,
  add column if not exists availability_error text;

/**
 * Available = Gelato reports the US/Canada stock region `in-stock` AND the product supports the US,
 * from a check no older than 6 hours. A shipping quote alone never counts.
 */
create or replace function public.shop_variant_available(v public.shop_product_variants)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(v.gelato_stock_status = 'in-stock' and v.gelato_us_supported
                  and v.availability_checked_at > now() - interval '6 hours', false);
$$;

/** Records one availability check: [{ product_uid, stock_status, us_supported, error }]. */
create or replace function public.shop_record_variant_availability(p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  if jsonb_typeof(p) <> 'array' then raise exception 'invalid_availability'; end if;
  for r in select * from jsonb_array_elements(p) loop
    update public.shop_product_variants set
      gelato_stock_status = left(r ->> 'stock_status', 40),
      gelato_us_supported = (r ->> 'us_supported')::boolean,
      availability_error = left(r ->> 'error', 120),
      availability_checked_at = now(),
      updated_at = now()
    where gelato_product_uid = r ->> 'product_uid';
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.shop_record_variant_availability(jsonb) from public, anon, authenticated;
grant execute on function public.shop_record_variant_availability(jsonb) to service_role;

/** Public list for the poster page: no UIDs, no stock caps, just what a shopper may pick. */
create or replace function public.shop_poster_variants()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'product_active', p.active and p.stock > 0,
    'variants', coalesce(jsonb_agg(jsonb_build_object(
        'key', v.variant_key, 'size', v.size, 'hanger', v.hanger_color, 'price_cents', v.price_cents,
        'available', public.shop_variant_available(v),
        'purchasable', p.active and p.stock > 0 and v.enabled and public.shop_variant_available(v),
        'checked_at', v.availability_checked_at) order by v.sort), '[]'))
  from public.shop_products p join public.shop_product_variants v on v.product_id = p.id
  where p.slug = 'family-values-poster'
  group by p.id;
$$;
revoke all on function public.shop_poster_variants() from public;
grant execute on function public.shop_poster_variants() to anon, authenticated, service_role;

-- ------------------------------------------------------------------ personalized order lines

alter table public.shop_order_items
  add column if not exists variant_id uuid references public.shop_product_variants(id),
  add column if not exists personalization jsonb check (personalization is null or jsonb_typeof(personalization) = 'object'),
  add column if not exists artwork_id uuid references public.shop_personalized_artwork(id);

alter table public.shop_personalized_artwork
  add column if not exists purpose text not null default 'order' check (purpose in ('order', 'sample', 'proof'));

/**
 * Opens a poster order: the same launch gate, tax rule and rate limit as shop_create_order,
 * then one personalized line at the variant's price with US shipping included ($0 rate).
 * p_available must come from a Gelato check made by the caller moments ago; it is recorded
 * and the variant must also be marked available here, so neither signal alone is enough.
 */
create or replace function public.shop_create_poster_order(
  p_variant_key text, p_personalization jsonb, p_client text, p_preview boolean, p_livemode boolean,
  p_public_allowed boolean, p_available boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.shop_settings%rowtype;
  p public.shop_products%rowtype;
  v public.shop_product_variants%rowtype;
  order_id uuid := gen_random_uuid();
  client_key text;
  line_name text;
begin
  select * into s from public.shop_settings;
  if s.checkout_mode = 'off'
     or (s.checkout_mode = 'preview' and (not coalesce(p_preview, false) or coalesce(p_livemode, true)))
     or (s.checkout_mode = 'live' and not coalesce(p_public_allowed, false)) then
    raise exception 'checkout_closed';
  end if;
  if coalesce(p_livemode, true) and (not s.tax_reviewed or s.tax_mode = 'manual') then
    raise exception 'tax_not_configured';
  end if;
  if p_personalization is null or jsonb_typeof(p_personalization) <> 'object' then
    raise exception 'invalid_cart';
  end if;

  client_key := encode(extensions.digest(coalesce(p_client, 'unknown') || current_date::text || (select salt from public.shop_secret), 'sha256'), 'hex');
  if not public.shop_allow(client_key, 'checkout', s.max_checkouts_per_hour, interval '1 hour') then
    raise exception 'rate_limited';
  end if;
  perform public.shop_release_stale();

  select v2.* into v from public.shop_product_variants v2 join public.shop_products p2 on p2.id = v2.product_id
   where p2.slug = 'family-values-poster' and v2.variant_key = p_variant_key;
  if not found or not v.enabled
     or not exists (select 1 from public.shop_products p3 where p3.id = v.product_id and p3.active) then
    raise exception 'unavailable:family-values-poster';
  end if;
  if not coalesce(p_available, false) or not public.shop_variant_available(v) then
    raise exception 'sold_out:family-values-poster';
  end if;

  -- The owner's cap on open poster orders, taken atomically like calendar stock.
  update public.shop_products set stock = stock - 1, updated_at = now()
   where id = v.product_id and active and stock >= 1
   returning * into p;
  if not found then
    raise exception 'sold_out:family-values-poster';
  end if;

  line_name := p.name || ' (' || replace(v.size, 'x', ' × ') || ' in, ' || replace(v.hanger_color, '-', ' ') || ' hanger)';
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
      'id', 'poster-included', 'label', 'US shipping (included)', 'amount_cents', 0, 'min_days', null, 'max_days', null)),
    'tax_rates', coalesce((select jsonb_agg(to_jsonb(t) order by t.state)
                             from public.shop_tax_rates t where t.active and s.tax_mode = 'manual'), '[]'));
end $$;
revoke all on function public.shop_create_poster_order(text, jsonb, text, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.shop_create_poster_order(text, jsonb, text, boolean, boolean, boolean, boolean) to service_role;

-- ------------------------------------------------------------------ owner sample drafts

create table if not exists public.shop_poster_samples (
  id uuid primary key,
  artwork_id uuid not null references public.shop_personalized_artwork(id),
  variant_id uuid not null references public.shop_product_variants(id),
  gelato_order_id text,
  status text not null default 'submitting' check (status in ('submitting', 'draft', 'needs_review', 'failed')),
  error_code text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.shop_poster_samples enable row level security;
revoke all on public.shop_poster_samples from anon, authenticated;
grant select, insert, update on public.shop_poster_samples to service_role;

-- ------------------------------------------------------------------ scheduled availability refresh

-- Every 3 hours: mint a 15-minute lookup token and ask shop-poster-admin to re-check all variants.
create or replace function public.shop_poster_availability_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from public.shop_gelato_lookup_tokens where expires_at < now();
  insert into public.shop_gelato_lookup_tokens(token_hash, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '15 minutes');
  perform net.http_post(
    url := 'https://uvqhmlqwmgnohhduttip.supabase.co/functions/v1/shop-poster-admin',
    body := '{"action":"refresh-availability"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lookup-token', token),
    timeout_milliseconds := 30000);
end $$;
revoke all on function public.shop_poster_availability_dispatch() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'omc-poster-availability';
    perform cron.schedule('omc-poster-availability', '17 */3 * * *', 'select public.shop_poster_availability_dispatch()');
  end if;
end $$;
