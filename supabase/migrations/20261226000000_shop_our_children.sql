-- Our Children: personalized framed family line art (natural wood frame, Gelato print on demand).
-- Runs after 20261225000000_shop_wall_art_ybh_artwork.sql. Safe to re-run.
--
-- NOTHING HERE TURNS ON SELLING OR FULFILLMENT:
--   * the product is inactive with zero stock (its order cap), so checkout refuses it;
--   * all four variant mappings are disabled;
--   * it is not a wall-art design (no shop_wall_art_designs row), so /shop, the sitemap and the
--     Pinterest feed don't list it; the page is noindex;
--   * every other product's rows, prices and functions are unchanged. shop_create_personalized_order
--     is re-created with ONE change: it also accepts 'our-children' (same gates otherwise).
-- Product UIDs: the standard natural wood framed poster (supabase/functions/_shared/wall-art/catalog.ts),
-- re-verified with the Gelato API on 2026-12-03 (activated, US supported, US-CA in stock; docs/shop/OUR_CHILDREN.md).
-- Prices: the wall art ladder, US shipping included. 16 × 20 is below the 30 % target: price change pending owner approval.

-- ------------------------------------------------------------------ product and variants

insert into public.shop_products (slug, name, description, details, price_cents, images, active, stock, max_per_order,
                                  includes_companion, ship_units, kind, tax_code, sort)
values
  ('our-children',
   'Our Children, personalized framed print',
   'A delicate fine-line drawing of your family''s hands, with each child''s name in handwritten lettering and your family name signed beneath.',
   array['One, two or three children, each named',
         'Your family name with a hand-drawn heart over the i',
         'Black, charcoal or warm brown lines on white or ivory paper',
         'Natural wood frame, plexiglass front, 200 gsm matte paper',
         'US shipping included'],
   9999, '[]', false, 0, 3, false, 1, 'physical', 'txcd_99999999', 47)
on conflict (slug) do nothing;

insert into public.shop_product_variants (product_id, variant_key, size, hanger_color, material, label, price_cents,
                                          gelato_product_uid, is_default, enabled, made_to_order, sort)
select p.id, v.variant_key, v.size, null, null, v.label, v.price_cents, v.uid, v.is_default, false, false, v.sort
from public.shop_products p
cross join (values
  (1, 'wood-12x16', '12x16', '12 × 16 in, natural wood frame', 7999, 'framed_poster_300x400-mm-12x16-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_ver', false),
  (2, 'wood-16x20', '16x20', '16 × 20 in, natural wood frame', 9999, 'framed_poster_400x500-mm-16x20-inch_natural-wood_wood_w12xt22-mm_plexiglass_400x500-mm-16x20-inch_200-gsm-80lb-uncoated_4-0_ver', true),
  (3, 'wood-18x24', '18x24', '18 × 24 in, natural wood frame', 11999, 'framed_poster_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver', false),
  (4, 'wood-24x32', '24x32', '24 × 32 in, natural wood frame', 15999, 'framed_poster_600x800-mm-24x32-inch_natural-wood_wood_w12xt22-mm_plexiglass_600x800-mm-24x32-inch_200-gsm-80lb-uncoated_4-0_ver', false)
) as v(sort, variant_key, size, label, price_cents, uid, is_default)
where p.slug = 'our-children'
on conflict (product_id, variant_key) do update
set size = excluded.size, label = excluded.label, gelato_product_uid = excluded.gelato_product_uid,
    is_default = excluded.is_default, made_to_order = false, sort = excluded.sort, enabled = false, updated_at = now();
-- (Prices are not overwritten on re-run: once the owner sets them in SQL or the admin, they stay.)

-- ------------------------------------------------------------------ artwork paths

alter table public.shop_personalized_artwork drop constraint if exists shop_personalized_artwork_path_format;
alter table public.shop_personalized_artwork add constraint shop_personalized_artwork_path_format check (
  storage_object_path ~ '^personalized/(family-values|house-rules|our-children)/[0-9a-f-]{36}\.pdf$');

-- ------------------------------------------------------------------ public variant list

/** For the product page: no UIDs, no caps. */
create or replace function public.shop_our_children_variants()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'product_active', p.active and p.stock > 0,
    'variants', coalesce(jsonb_agg(jsonb_build_object(
        'key', v.variant_key, 'size', v.size, 'price_cents', v.price_cents,
        'enabled', v.enabled,
        'available', public.shop_variant_available(v),
        'purchasable', p.active and p.stock > 0 and v.enabled and public.shop_variant_available(v),
        'checked_at', v.availability_checked_at) order by v.sort), '[]'))
  from public.shop_products p join public.shop_product_variants v on v.product_id = p.id
  where p.slug = 'our-children'
  group by p.id;
$$;
revoke all on function public.shop_our_children_variants() from public;
grant execute on function public.shop_our_children_variants() to anon, authenticated, service_role;

-- ------------------------------------------------------------------ personalized checkout (one change: the slug gate)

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
  if p_product_slug is null or p_product_slug not in ('family-house-rules', 'our-children') then raise exception 'invalid_cart'; end if;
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

-- An our-children line must come from shop-our-children-checkout (variant + validated design), so the
-- generic /checkout can never sell it. Personalization is frozen by shop_personalization_frozen (all products).
create or replace function public.shop_our_children_line_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.product_slug = 'our-children' and (new.variant_id is null or new.personalization is null) then
    raise exception 'unavailable:our-children';
  end if;
  return new;
end $$;
drop trigger if exists shop_our_children_line_guard on public.shop_order_items;
create trigger shop_our_children_line_guard before insert on public.shop_order_items
  for each row execute function public.shop_our_children_line_guard();

-- ------------------------------------------------------------------ scheduled availability refresh

-- Every 3 hours, offset from the other jobs: a 15-minute lookup token for shop-our-children-admin.
create or replace function public.shop_our_children_availability_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from public.shop_gelato_lookup_tokens where expires_at < now();
  insert into public.shop_gelato_lookup_tokens(token_hash, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '15 minutes');
  perform net.http_post(
    url := 'https://uvqhmlqwmgnohhduttip.supabase.co/functions/v1/shop-our-children-admin',
    body := '{"action":"refresh-availability"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lookup-token', token),
    timeout_milliseconds := 30000);
end $$;
revoke all on function public.shop_our_children_availability_dispatch() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'omc-our-children-availability';
    perform cron.schedule('omc-our-children-availability', '7 */3 * * *', 'select public.shop_our_children_availability_dispatch()');
  end if;
end $$;
