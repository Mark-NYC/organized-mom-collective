-- Personalized Family House Rules sign (tall 1:3 canvas or wood print, Gelato print on demand).
-- Runs after 20261219000000_shop_family_values_poster_launch.sql. Safe to re-run.
--
-- NOTHING HERE TURNS ON SELLING OR FULFILLMENT:
--   * the product is inactive with zero stock (its order cap), so checkout refuses it;
--   * all eight variant mappings are disabled;
--   * the Family Values Poster's rows, prices, functions and availability rule are unchanged
--     (its variants are not made-to-order, so shop_variant_available treats them exactly as before);
--   * the calendar's shop_gelato_products row and the shop-gelato-draft function are untouched.
-- Product UIDs, US support and US quotes verified with the Gelato API on 2026-12-01
-- (supabase/GELATO.md → Family House Rules). Prices include US shipping.

-- ------------------------------------------------------------------ variants: generic columns

alter table public.shop_product_variants
  add column if not exists material text,
  add column if not exists label text,
  -- Gelato reports print-on-demand canvas and wood as `non-stockable` (made from raw stock, no
  -- inventory). For variants marked made_to_order that status counts as available.
  add column if not exists made_to_order boolean not null default false;

-- The size and hanger checks were written for the poster alone; keep them for the poster and allow
-- other personalized products. Hanger color is optional (house rules have none).
alter table public.shop_product_variants drop constraint if exists shop_product_variants_size_check;
alter table public.shop_product_variants drop constraint if exists shop_product_variants_hanger_color_check;
alter table public.shop_product_variants alter column hanger_color drop not null;
alter table public.shop_product_variants drop constraint if exists shop_product_variants_size_format;
alter table public.shop_product_variants add constraint shop_product_variants_size_format check (size ~ '^[0-9]{1,2}x[0-9]{1,2}$');
alter table public.shop_product_variants drop constraint if exists shop_product_variants_hanger_known;
alter table public.shop_product_variants add constraint shop_product_variants_hanger_known
  check (hanger_color is null or hanger_color in ('natural-wood', 'black', 'white'));
alter table public.shop_product_variants drop constraint if exists shop_product_variants_material_known;
alter table public.shop_product_variants add constraint shop_product_variants_material_known
  check (material is null or material in ('canvas-slim', 'canvas-thick', 'wood-10', 'wood-20'));

/** Unchanged for stockable variants; made-to-order variants also accept Gelato's `non-stockable`. */
create or replace function public.shop_variant_available(v public.shop_product_variants)
returns boolean language sql stable set search_path = '' as $$
  select coalesce((v.gelato_stock_status = 'in-stock' or (v.made_to_order and v.gelato_stock_status = 'non-stockable'))
                  and v.gelato_us_supported
                  and v.availability_checked_at > now() - interval '6 hours', false);
$$;

-- ------------------------------------------------------------------ product and variants

insert into public.shop_products (slug, name, description, details, price_cents, images, active, stock, max_per_order,
                                  includes_companion, ship_units, kind, tax_code, sort)
values
  ('family-house-rules',
   'Personalized Family House Rules',
   'Your family''s own house rules, designed by you and printed on a tall canvas: a daily reminder of how your family wants to live together.',
   array['Personalized heading, family name and 5 to 15 house rules',
         'Three designs: Modern Farmhouse, Timeless Serif, Modern Minimalist',
         '8 × 24 in or 12 × 36 in, portrait',
         'Gallery-wrapped canvas on a slim (0.8 in) or thick (1.6 in) wood frame',
         'US shipping included'],
   6900, '[]', false, 0, 3, false, 1, 'physical', 'txcd_99999999', 46)
on conflict (slug) do nothing;

insert into public.shop_product_variants (product_id, variant_key, size, hanger_color, material, label, price_cents,
                                          gelato_product_uid, is_default, enabled, made_to_order, sort)
select p.id, v.variant_key, v.size, null, v.material, v.label, v.price_cents, v.uid, v.is_default, false, true, v.sort
from public.shop_products p
cross join (values
  (1, 'canvas-slim-8x24', '8x24', 'canvas-slim', 'slim canvas, 8 × 24 in', 6900, 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', false),
  (2, 'canvas-slim-12x36', '12x36', 'canvas-slim', 'slim canvas, 12 × 36 in', 10900, 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', true),
  (3, 'canvas-thick-8x24', '8x24', 'canvas-thick', 'thick canvas, 8 × 24 in', 7900, 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', false),
  (4, 'canvas-thick-12x36', '12x36', 'canvas-thick', 'thick canvas, 12 × 36 in', 12400, 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', false),
  (5, 'wood-10-8x24', '8x24', 'wood-10', 'wood print 10 mm, 20 × 60 cm', 11900, 'wood_200x600-mm-8x24-inch_lined-plywood_10-mm_hor-grain_4-0_ver', false),
  (6, 'wood-10-12x36', '12x36', 'wood-10', 'wood print 10 mm, 30 × 90 cm', 15900, 'wood_300x900-mm-12x36-inch_lined-plywood_10-mm_hor-grain_4-0_ver', false),
  (7, 'wood-20-8x24', '8x24', 'wood-20', 'wood print 20 mm, 20 × 60 cm', 14900, 'wood_200x600-mm-8x24-inch_lined-plywood_20-mm_hor-grain_4-0_ver', false),
  (8, 'wood-20-12x36', '12x36', 'wood-20', 'wood print 20 mm, 30 × 90 cm', 19900, 'wood_300x900-mm-12x36-inch_lined-plywood_20-mm_hor-grain_4-0_ver', false)
) as v(sort, variant_key, size, material, label, price_cents, uid, is_default)
where p.slug = 'family-house-rules'
on conflict (product_id, variant_key) do update
set size = excluded.size, material = excluded.material, label = excluded.label, price_cents = excluded.price_cents,
    gelato_product_uid = excluded.gelato_product_uid, is_default = excluded.is_default, made_to_order = true,
    sort = excluded.sort, enabled = false, updated_at = now();

-- ------------------------------------------------------------------ artwork paths

alter table public.shop_personalized_artwork drop constraint if exists shop_personalized_artwork_storage_object_path_check;
alter table public.shop_personalized_artwork drop constraint if exists shop_personalized_artwork_path_format;
alter table public.shop_personalized_artwork add constraint shop_personalized_artwork_path_format check (
  storage_object_path ~ '^personalized/(family-values|house-rules)/[0-9a-f-]{36}\.pdf$');

-- ------------------------------------------------------------------ public variant list

/** For the product page and feed: no UIDs, no caps. `enabled` lets the page show only switched-on materials. */
create or replace function public.shop_house_rules_variants()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'product_active', p.active and p.stock > 0,
    'variants', coalesce(jsonb_agg(jsonb_build_object(
        'key', v.variant_key, 'material', v.material, 'size', v.size, 'price_cents', v.price_cents,
        'enabled', v.enabled,
        'available', public.shop_variant_available(v),
        'purchasable', p.active and p.stock > 0 and v.enabled and public.shop_variant_available(v),
        'checked_at', v.availability_checked_at) order by v.sort), '[]'))
  from public.shop_products p join public.shop_product_variants v on v.product_id = p.id
  where p.slug = 'family-house-rules'
  group by p.id;
$$;
revoke all on function public.shop_house_rules_variants() from public;
grant execute on function public.shop_house_rules_variants() to anon, authenticated, service_role;

-- ------------------------------------------------------------------ personalized checkout

/**
 * Opens an order for one personalized, variant-based product (today: family-house-rules).
 * Same gates as shop_create_poster_order (which stays as it is for the poster): launch switch,
 * tax rule, rate limit, product active, variant enabled, fresh Gelato availability, one unit of
 * the owner's order cap. One line at the variant's price, US shipping included ($0 rate).
 */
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
  if p_product_slug is distinct from 'family-house-rules' then raise exception 'invalid_cart'; end if;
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

-- A house-rules line must come from shop-house-rules-checkout (variant + validated design), so the
-- generic /checkout can never sell it. The poster keeps its own guard.
create or replace function public.shop_house_rules_line_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.product_slug = 'family-house-rules' and (new.variant_id is null or new.personalization is null) then
    raise exception 'unavailable:family-house-rules';
  end if;
  return new;
end $$;
drop trigger if exists shop_house_rules_line_guard on public.shop_order_items;
create trigger shop_house_rules_line_guard before insert on public.shop_order_items
  for each row execute function public.shop_house_rules_line_guard();

-- A purchased design never changes: the personalization and variant of a line are frozen once
-- written (any product). The artwork link may still be filled in by fulfillment.
create or replace function public.shop_personalization_frozen()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.personalization is not null and (new.personalization is distinct from old.personalization or new.variant_id is distinct from old.variant_id) then
    raise exception 'personalization_immutable';
  end if;
  return new;
end $$;
drop trigger if exists shop_personalization_frozen on public.shop_order_items;
create trigger shop_personalization_frozen before update on public.shop_order_items
  for each row execute function public.shop_personalization_frozen();

-- ------------------------------------------------------------------ scheduled availability refresh

-- Every 3 hours, offset from the poster's job: a 15-minute lookup token for shop-house-rules-admin.
create or replace function public.shop_house_rules_availability_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from public.shop_gelato_lookup_tokens where expires_at < now();
  insert into public.shop_gelato_lookup_tokens(token_hash, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '15 minutes');
  perform net.http_post(
    url := 'https://uvqhmlqwmgnohhduttip.supabase.co/functions/v1/shop-house-rules-admin',
    body := '{"action":"refresh-availability"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lookup-token', token),
    timeout_milliseconds := 30000);
end $$;
revoke all on function public.shop_house_rules_availability_dispatch() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'omc-house-rules-availability';
    perform cron.schedule('omc-house-rules-availability', '47 */3 * * *', 'select public.shop_house_rules_availability_dispatch()');
  end if;
end $$;
