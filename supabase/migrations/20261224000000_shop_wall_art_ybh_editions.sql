-- You Belong Here: two editions in The Belonging Collection (owner request 2026-12-03).
-- Literary = the existing draft `you-belong-here` (primary edition, created first, so it lists first).
-- Editorial = a new draft `you-belong-here-editorial`, created exactly as /admin/wall-art creates a design
-- (shop_wall_art_create_design: six INACTIVE products at the catalog's default prices, stock 0, variants and
-- DISABLED Gelato mappings with the verified natural wood UIDs; sizes and UIDs from catalog.ts FRAMES).
-- Copy and SEO only otherwise. Both stay drafts: no artwork, no approved files, no sales, no Etsy listing.
-- Photos are NOT set here: they are imported with shop-wall-art-admin `import-repo-images` from design/wall-art/.
-- Idempotent; touches only You Belong Here rows.

update public.shop_wall_art_designs set
  title = 'You Belong Here Framed Wall Art, Literary Edition',
  description = 'A quiet welcome for the wall your family walks past every day. “You belong” is set in a classic book serif and “here.” follows in a flowing italic, black on white matte paper. Framed in natural wood behind plexiglass and printed to order in the US, it suits an entryway, a family room or a child’s bedroom.',
  story = 'The Belonging Collection is about what a home says back to the people in it. Organized moms raise organized families, and that starts with everyone knowing they have a place here: a hook for their backpack, a part in the plan and a wall that says it plainly. The Literary Edition is the softer of the two You Belong Here prints, with the feel of a favorite line from a book. For the same words in a bolder, magazine-style setting, see the Editorial Edition.',
  details = array['Lettering: “You belong” in a classic serif, with “here.” in italic below it','Black lettering centered on white matte paper, with generous white space around it','Six sizes, from 12 × 16 in to 24 × 36 in']::text[],
  seo_title = 'You Belong Here Framed Wall Art Print, Literary Serif Edition',
  seo_description = '“You belong here.” in a classic book serif with an italic finish, framed in natural wood. Entryway and family room wall art in six sizes, printed to order.',
  updated_at = now()
where slug = 'you-belong-here' and status = 'draft';

-- Checkout, order emails and Gelato drafts name the product: say which edition it is.
update public.shop_products set
  name = 'You Belong Here Framed Wall Art, Literary Edition',
  description = 'You Belong Here, Literary Edition, printed to order and framed in natural wood with a plexiglass front.',
  updated_at = now()
where slug in (select product_slug from public.shop_wall_art_variants where design_slug = 'you-belong-here') and not active;

do $$
begin
  if not exists (select 1 from public.shop_wall_art_designs where slug = 'you-belong-here-editorial') then
    perform public.shop_wall_art_create_design(jsonb_build_object(
      'slug', 'you-belong-here-editorial',
      'sku_code', 'YBHE',
      'title', 'You Belong Here Framed Wall Art, Editorial Edition',
      'artwork_name', 'You Belong Here, Editorial Edition',
      'collection', 'The Belonging Collection',
      'description', 'The same welcome, said with more confidence. “You / belong / here.” is stacked on three lines in a bold, high-contrast serif and finished with a short rule underneath, black on white matte paper. Framed in natural wood behind plexiglass and printed to order in the US, it holds its own above an entryway console, in a living room or at the center of a wall of family photos.',
      'story', 'The Belonging Collection is about what a home says back to the people in it: everyone here has a place and a part to play. The Editorial Edition sets the words like a magazine cover, so they read clearly from across the room. If you prefer something softer, the Literary Edition sets the same line in a classic book serif with an italic finish.',
      'details', to_jsonb(array['Lettering: “You belong here.” stacked on three lines in a bold serif, with a short line underneath','Black lettering centered on white matte paper','Six sizes, from 12 × 16 in to 24 × 36 in']::text[]),
      'seo_title', 'You Belong Here Framed Wall Art Print, Bold Editorial Serif',
      'seo_description', '“You belong here.” stacked in a bold, high-contrast serif with a fine underline, framed in natural wood. Modern entryway wall art in six sizes, printed to order.',
      'background', 'white',
      'sizes', '[{"size": "12x16", "label": "12 × 16 in", "uid": "framed_poster_300x400-mm-12x16-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_ver", "price_cents": 7999, "etsy_price_cents": 8999, "paper": "Paper 30 × 40 cm (about 12 × 16 in)"}, {"size": "12x18", "label": "12 × 18 in", "uid": "framed_poster_300x450-mm-12x18-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x450-mm-12x18-inch_200-gsm-80lb-uncoated_4-0_ver", "price_cents": 8499, "etsy_price_cents": 9499, "paper": "Paper 30 × 45 cm (about 12 × 18 in)"}, {"size": "16x20", "label": "16 × 20 in", "uid": "framed_poster_400x500-mm-16x20-inch_natural-wood_wood_w12xt22-mm_plexiglass_400x500-mm-16x20-inch_200-gsm-80lb-uncoated_4-0_ver", "price_cents": 9999, "etsy_price_cents": 11499, "paper": "Paper 40 × 50 cm (about 16 × 20 in)"}, {"size": "18x24", "label": "18 × 24 in", "uid": "framed_poster_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver", "price_cents": 11999, "etsy_price_cents": 13499, "paper": "Paper 45 × 60 cm (about 18 × 24 in)"}, {"size": "24x32", "label": "24 × 32 in", "uid": "framed_poster_600x800-mm-24x32-inch_natural-wood_wood_w12xt22-mm_plexiglass_600x800-mm-24x32-inch_200-gsm-80lb-uncoated_4-0_ver", "price_cents": 15999, "etsy_price_cents": 17999, "paper": "Paper 60 × 80 cm (about 24 × 32 in)"}, {"size": "24x36", "label": "24 × 36 in", "uid": "framed_poster_600x900-mm-24x36-inch_natural-wood_wood_w12xt22-mm_plexiglass_600x900-mm-24x36-inch_200-gsm-80lb-uncoated_4-0_ver", "price_cents": 19999, "etsy_price_cents": 21499, "paper": "Paper 60 × 90 cm (about 24 × 36 in)"}]'::jsonb
    ));
  end if;
end $$;
