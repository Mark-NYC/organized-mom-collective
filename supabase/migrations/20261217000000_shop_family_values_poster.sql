-- Personalized Family Values Poster: product, Gelato variant mappings and private artwork records.
-- Runs after 20261216000000_shop_gelato_lookup_tokens.sql. Safe to re-run.
--
-- NOTHING HERE TURNS ON SELLING OR FULFILLMENT:
--   * the product is inactive with zero stock (checkout refuses it);
--   * every variant mapping is disabled;
--   * the calendar's shop_gelato_products row and the shop-gelato-draft function are untouched.
-- Product UIDs verified against the Gelato Product Catalog API on 2026-11-30 (supabase/GELATO.md →
-- Family Values Poster). Prices include US shipping: checkout must charge $0 shipping for this
-- product before it is switched on (not built yet).
--
-- Generated artwork lives in the existing PRIVATE bucket `gelato-print-files` under
-- `personalized/family-values/<artwork id>.pdf` (no storage policies: service role only).
-- Only the object path is stored here, never a URL.

insert into public.shop_products (slug, name, description, details, price_cents, images, active, stock, max_per_order,
                                  includes_companion, ship_units, kind, tax_code, sort)
values
  ('family-values-poster',
   'Personalized Family Values Poster',
   'Your family name and six values you chose together, printed on matte paper and hung from a wooden hanger.',
   array['Personalized with your family name, six values and their meanings',
         '12 × 16 in (30 × 40 cm) or 18 × 24 in (45 × 60 cm), portrait',
         'Classic matte paper, 170 gsm', 'Wooden hanger: natural wood, black or white',
         'US shipping included'],
   4499, '[]', false, 0, 5, false, 1, 'physical', 'txcd_99999999', 45)
on conflict (slug) do nothing;

create table if not exists public.shop_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete cascade,
  variant_key text not null check (variant_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  size text not null check (size in ('12x16', '18x24')),
  hanger_color text not null check (hanger_color in ('natural-wood', 'black', 'white')),
  price_cents int not null check (price_cents between 50 and 100000),
  shipping_included boolean not null default true,
  gelato_product_uid text not null check (length(gelato_product_uid) between 3 and 250),
  is_default boolean not null default false,
  enabled boolean not null default false,
  sort int not null default 0,
  updated_at timestamptz not null default now(),
  unique (product_id, variant_key)
);
create unique index if not exists shop_product_variants_one_default
  on public.shop_product_variants (product_id) where is_default;
alter table public.shop_product_variants enable row level security;
revoke all on public.shop_product_variants from anon, authenticated;
grant select, insert, update on public.shop_product_variants to service_role;

insert into public.shop_product_variants (product_id, variant_key, size, hanger_color, price_cents, gelato_product_uid, is_default, enabled, sort)
select p.id, v.variant_key, v.size, v.hanger_color, v.price_cents, v.uid, v.is_default, false, v.sort
from public.shop_products p
cross join (values
  (1, '12x16-natural-wood', '12x16', 'natural-wood', 4499, 'wall_hanging_poster_310-mm_natural-wood_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', false),
  (2, '12x16-black', '12x16', 'black', 4499, 'wall_hanging_poster_310-mm_black_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', false),
  (3, '12x16-white', '12x16', 'white', 4499, 'wall_hanging_poster_310-mm_white_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', false),
  (4, '18x24-natural-wood', '18x24', 'natural-wood', 4999, 'wall_hanging_poster_450-mm_natural-wood_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', true),
  (5, '18x24-black', '18x24', 'black', 4999, 'wall_hanging_poster_450-mm_black_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', false),
  (6, '18x24-white', '18x24', 'white', 4999, 'wall_hanging_poster_450-mm_white_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', false)
) as v(sort, variant_key, size, hanger_color, price_cents, uid, is_default)
where p.slug = 'family-values-poster'
on conflict (product_id, variant_key) do update
set size = excluded.size, hanger_color = excluded.hanger_color, price_cents = excluded.price_cents,
    gelato_product_uid = excluded.gelato_product_uid, is_default = excluded.is_default,
    sort = excluded.sort, enabled = false, updated_at = now();

-- One row per generated print file. Customer words live here and in the private PDF only.
create table if not exists public.shop_personalized_artwork (
  id uuid primary key,
  product_id uuid not null references public.shop_products(id),
  variant_id uuid not null references public.shop_product_variants(id),
  order_item_id uuid references public.shop_order_items(id),
  personalization jsonb not null check (jsonb_typeof(personalization) = 'object'),
  design_version text not null check (length(design_version) between 3 and 80),
  storage_object_path text not null unique check (
    storage_object_path ~ '^personalized/family-values/[0-9a-f-]{36}\.pdf$'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size int not null check (byte_size between 1 and 50000000),
  page_mm jsonb not null,
  status text not null default 'generated' check (status in ('generated', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists shop_personalized_artwork_order_item on public.shop_personalized_artwork (order_item_id);
alter table public.shop_personalized_artwork enable row level security;
revoke all on public.shop_personalized_artwork from anon, authenticated;
grant select, insert, update on public.shop_personalized_artwork to service_role;
