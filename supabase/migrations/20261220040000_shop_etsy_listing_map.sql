-- Etsy listings the owner created by hand, registered against our products (owner decision 2026-12-01:
-- the listing is made in Etsy; we only read it). The order import treats every transaction from a
-- registered listing as that product, and the registration check reads the listing (read-only) to confirm
-- its personalization questions and variations match the central mapping. Service role only. Additive.
create table if not exists public.shop_etsy_listings (
  listing_id text primary key check (listing_id ~ '^[0-9]{1,20}$'),
  product_slug text not null check (product_slug ~ '^[a-z0-9-]{1,60}$'),
  registered_by uuid,
  registered_at timestamptz not null default now(),
  last_check jsonb,
  last_checked_at timestamptz
);
alter table public.shop_etsy_listings enable row level security;
revoke all on public.shop_etsy_listings from anon, authenticated;
grant select, insert, update on public.shop_etsy_listings to service_role;
