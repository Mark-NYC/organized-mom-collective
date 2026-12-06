-- Together Since: personalized framed wedding and anniversary print (landscape 4:3, natural wood frame).
-- Runs after 20261229000000_shop_perfect_blend_catalog.sql. Safe to re-run.
--
-- NOTHING HERE TURNS ON SELLING: the product is created inactive with a zero order cap and both size
-- mappings disabled. The owner (or the launch step in docs/shop/TOGETHER_SINCE.md) switches it on after the
-- Gelato preview drafts and mappings are verified. Every other product's rows, prices and functions are unchanged.
--
-- Products: the standard natural wood framed poster's LANDSCAPE (`_hor`) twins, verified with the Gelato
-- Product, Stock, Prices and Quote APIs on 2026-12-06 (activated, Orientation hor, US supported, US-CA in stock).
-- Prices: the live Etsy prices ($69.99 / $109.99, US shipping included), below the wall art ladder ($79.99 / $119.99)
-- for these frames; see docs/shop/TOGETHER_SINCE.md.

-- ------------------------------------------------------------------ product and variants

insert into public.shop_products (slug, name, description, details, price_cents, images, active, stock, max_per_order,
                                  includes_companion, ship_units, kind, tax_code, sort)
values
  ('together-since',
   'Together Since, personalized framed print',
   'Your two names in flowing script, your special date and an intertwined double heart, framed in natural wood. A personalized wedding and anniversary keepsake.',
   array['Two names, your date and an optional heading',
         'Five colorways: Ivory & Ink, Black & White, Rust & Butter, Olive & Cream, Oxblood & Blush',
         'Landscape 16 × 12 or 24 × 18 in',
         'Natural wood frame, plexiglass front, 200 gsm matte paper',
         'US shipping included'],
   6999, '[]', false, 0, 3, false, 1, 'physical', 'txcd_99999999', 48)
on conflict (slug) do nothing;

insert into public.shop_product_variants (product_id, variant_key, size, hanger_color, material, label, price_cents,
                                          gelato_product_uid, is_default, enabled, made_to_order, sort)
select p.id, v.variant_key, v.size, null, null, v.label, v.price_cents, v.uid, v.is_default, false, false, v.sort
from public.shop_products p
cross join (values
  (1, 'wood-16x12', '16x12', '16 × 12 in, natural wood frame', 6999,
   'framed_poster_300x400-mm-12x16-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', true),
  (2, 'wood-24x18', '24x18', '24 × 18 in, natural wood frame', 10999,
   'framed_poster_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_hor', false)
) as v(sort, variant_key, size, label, price_cents, uid, is_default)
where p.slug = 'together-since'
on conflict (product_id, variant_key) do update
set size = excluded.size, label = excluded.label, gelato_product_uid = excluded.gelato_product_uid,
    is_default = excluded.is_default, made_to_order = false, sort = excluded.sort, updated_at = now();
-- (Prices and the enabled flag are not overwritten on re-run.)

-- Registered for the personalized checkout RPC (shop_create_personalized_order checks this registry, created by
-- 20261228000000_product_studio.sql). Guarded because the household rollback rehearsal applies every *_shop_*
-- migration before the non-shop ones; production has the registry, and this insert ran there on 2026-12-06.
do $$ begin
  if to_regclass('public.shop_personalized_products') is not null then
    insert into public.shop_personalized_products (slug, source) values ('together-since', 'legacy')
    on conflict (slug) do nothing;
  end if;
end $$;

-- ------------------------------------------------------------------ artwork paths

alter table public.shop_personalized_artwork drop constraint if exists shop_personalized_artwork_path_format;
alter table public.shop_personalized_artwork add constraint shop_personalized_artwork_path_format check (
  storage_object_path ~ '^personalized/(family-values|house-rules|our-children|together-since)/[0-9a-f-]{36}\.pdf$');

-- ------------------------------------------------------------------ public variant list (no UIDs, no caps)

create or replace function public.shop_together_since_variants()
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
  where p.slug = 'together-since'
  group by p.id;
$$;
revoke all on function public.shop_together_since_variants() from public;
grant execute on function public.shop_together_since_variants() to anon, authenticated, service_role;

-- ------------------------------------------------------------------ line guard

-- A together-since line must come from shop-together-since-checkout (variant + validated design + version),
-- so the generic /checkout can never sell it. shop_personalization_frozen freezes it once written.
create or replace function public.shop_together_since_line_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.product_slug = 'together-since' and (new.variant_id is null or new.personalization is null
     or coalesce(new.personalization ->> 'design_version', '') !~ '^together-since-v[0-9]+$') then
    raise exception 'unavailable:together-since';
  end if;
  return new;
end $$;
drop trigger if exists shop_together_since_line_guard on public.shop_order_items;
create trigger shop_together_since_line_guard before insert on public.shop_order_items
  for each row execute function public.shop_together_since_line_guard();

-- ------------------------------------------------------------------ Etsy orders (listing 4633692483)

create table if not exists public.shop_etsy_together_since_orders (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,20}$'),
  receipt_id text not null check (receipt_id ~ '^[0-9]{1,20}$'),
  listing_id text not null references public.shop_etsy_listings(listing_id) check (listing_id = '4633692483'),
  quantity integer not null check (quantity > 0),
  payment_status text not null check (payment_status in ('paid','unpaid','canceled','refunded','shipped')),
  status text not null default 'review' check (status in ('review','submitting','drafted','failed','uncertain')),
  raw_text text not null default '' check (length(raw_text) <= 1024),
  parsed jsonb,
  variant jsonb,
  personalization jsonb,
  problems text[] not null,
  recipient jsonb,
  revision uuid not null default gen_random_uuid(),
  corrected_by uuid,
  approved_by uuid,
  approved_at timestamptz,
  artwork_id uuid references public.shop_personalized_artwork(id),
  gelato_order_id text,
  error_code text,
  imported_at timestamptz not null default now()
);
alter table public.shop_etsy_together_since_orders enable row level security;
revoke all on public.shop_etsy_together_since_orders from public, anon, authenticated;
grant select, insert, update on public.shop_etsy_together_since_orders to service_role;

-- Atomic claim of the reviewed revision before the single Gelato request: one draft per transaction, ever.
create or replace function public.shop_etsy_together_since_claim(p_transaction text, p_revision uuid, p_user uuid, p_artwork uuid)
returns boolean language sql set search_path = '' as $$
  with claimed as (
    update public.shop_etsy_together_since_orders
    set status = 'submitting', approved_by = p_user, approved_at = now(), artwork_id = p_artwork
    where transaction_id = p_transaction and revision = p_revision and status = 'review'
      and payment_status = 'paid' and cardinality(problems) = 0 and personalization is not null
    returning 1
  )
  select exists (select 1 from claimed);
$$;
revoke all on function public.shop_etsy_together_since_claim(text, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.shop_etsy_together_since_claim(text, uuid, uuid, uuid) to service_role;

-- ------------------------------------------------------------------ scheduled availability refresh

create or replace function public.shop_together_since_availability_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from public.shop_gelato_lookup_tokens where expires_at < now();
  insert into public.shop_gelato_lookup_tokens(token_hash, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '15 minutes');
  perform net.http_post(
    url := 'https://uvqhmlqwmgnohhduttip.supabase.co/functions/v1/shop-together-since-admin',
    body := '{"action":"refresh-availability"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lookup-token', token),
    timeout_milliseconds := 30000);
end $$;
revoke all on function public.shop_together_since_availability_dispatch() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'omc-together-since-availability';
    perform cron.schedule('omc-together-since-availability', '37 */3 * * *', 'select public.shop_together_since_availability_dispatch()');
  end if;
end $$;
