-- Perfect Blend catalog staging. Owner approved all four Gelato proofs on 2026-12-06.
-- Keep checkout closed until personalized order proofing and routing are verified.
insert into public.shop_products (
  slug, name, description, details, price_cents, images, active, stock,
  max_per_order, includes_companion, ship_units, kind, tax_code, sort
) values (
  'the-perfect-blend', 'The Perfect Blend Personalized Canvas',
  'Personalized panoramic canvas with family names and an optional established year.',
  array['24 × 8 in or 36 × 12 in', 'Slim or thick stretched canvas', 'Five colors', '2 to 10 names'],
  6999, '[]', false, 0, 3, false, 1, 'physical', 'txcd_99999999', 91
) on conflict (slug) do nothing;

insert into public.shop_product_variants (
  product_id, variant_key, size, material, label, price_cents,
  gelato_product_uid, is_default, enabled, made_to_order, sort
)
select p.id, v.key, v.size, v.material, v.label, v.cents, v.uid, v.rank = 1, false, true, v.rank
from public.shop_products p
cross join (values
  ('canvas-slim-8x24', '8x24', 'canvas-slim', '24 × 8 in, 0.8 in deep', 6999, 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', 1),
  ('canvas-thick-8x24', '8x24', 'canvas-thick', '24 × 8 in, 1.6 in deep', 8499, 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', 2),
  ('canvas-slim-12x36', '12x36', 'canvas-slim', '36 × 12 in, 0.8 in deep', 10999, 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', 3),
  ('canvas-thick-12x36', '12x36', 'canvas-thick', '36 × 12 in, 1.6 in deep', 12999, 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', 4)
) as v(key, size, material, label, cents, uid, rank)
where p.slug = 'the-perfect-blend'
on conflict (product_id, variant_key) do nothing;
