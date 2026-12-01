-- Family House Rules: owner's launch prices for canvas (decision 2026-12-01). US shipping included.
-- Slim 8×24 $69 and slim 12×36 $109 are unchanged; thick canvas moves to $89 and $139.
-- Product stays inactive and every variant disabled; wood stays seeded and disabled for later.
-- Runs after 20261220000000_shop_family_house_rules.sql. Safe to re-run.
update public.shop_product_variants v set price_cents = x.price_cents, updated_at = now()
  from public.shop_products p,
       (values ('canvas-thick-8x24', 8900), ('canvas-thick-12x36', 13900)) as x(variant_key, price_cents)
 where p.id = v.product_id and p.slug = 'family-house-rules' and v.variant_key = x.variant_key
   and v.price_cents <> x.price_cents;
