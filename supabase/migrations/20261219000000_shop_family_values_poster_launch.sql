-- Family Values Poster: public launch (owner decision 2026-11-30, launching without physical samples).
-- Runs after 20261218000000_shop_family_values_poster_checkout.sql. Safe to re-run.
--
--   * all six variants enabled; each is still sold only while Gelato reports it in stock for the US
--     (shop_variant_available: US-CA in-stock AND US supported AND checked within 6 hours);
--   * product active with an initial cap of 10 open orders (stock = cap for print on demand);
--   * product image: the owner's lifestyle mockup (also public/email/family-values-poster.jpg);
--   * fulfillment unchanged: paid orders become Gelato DRAFTS only from /admin/poster, converted by hand.
-- The calendar products, mappings and functions are not touched.

-- A poster line must come from shop-poster-checkout (variant + validated design). The shop's generic
-- checkout (shop_create_order) has neither, so /checkout?product=family-values-poster is refused
-- with "unavailable" and the whole reservation rolls back.
create or replace function public.shop_poster_line_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.product_slug = 'family-values-poster' and (new.variant_id is null or new.personalization is null) then
    raise exception 'unavailable:family-values-poster';
  end if;
  return new;
end $$;
drop trigger if exists shop_poster_line_guard on public.shop_order_items;
create trigger shop_poster_line_guard before insert on public.shop_order_items
  for each row execute function public.shop_poster_line_guard();

update public.shop_products set
  images = '[{"src":"/images/shop/family-values/family-values-hanging-poster-natural-wood.webp","alt":"Personalized family values poster on a natural wood hanger above an oak console"}]',
  updated_at = now()
where slug = 'family-values-poster';

update public.shop_product_variants v set enabled = true, updated_at = now()
  from public.shop_products p
 where p.id = v.product_id and p.slug = 'family-values-poster' and not v.enabled;

-- Launch with a cap of 10 open orders. Re-running never raises a cap the owner has since lowered or raised.
update public.shop_products set active = true, stock = 10, updated_at = now()
 where slug = 'family-values-poster' and not active;
