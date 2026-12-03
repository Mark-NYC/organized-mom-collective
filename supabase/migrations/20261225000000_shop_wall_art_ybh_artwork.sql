-- You Belong Here: the final artwork arrived (2026-12-03). It is warm near-black (#28251F) lettering on an ivory
-- (#F5F0E6) background that runs into the 4 mm bleed. So:
--  * background = 'full-bleed': the production file prints the master's own bleed 1:1 (no white bleed added, never
--    bleed twice). Allowed only while nothing is approved (the same rule /admin/wall-art enforces).
--  * copy: "black on white matte paper" was written before the artwork existed; it's ivory. The Editorial lettering is
--    a regular-weight high-contrast serif with "belong" set largest, not a bold one.
-- Typography and artwork are untouched. Drafts only; idempotent; touches only the two You Belong Here designs.

update public.shop_wall_art_designs d set background = 'full-bleed', updated_at = now()
where d.slug in ('you-belong-here', 'you-belong-here-editorial') and d.status = 'draft' and d.background <> 'full-bleed'
  and not exists (select 1 from public.shop_wall_art_print_files f where f.design_slug = d.slug and f.approved);

update public.shop_wall_art_designs set
  description = 'A quiet welcome for the wall your family walks past every day. “You belong” is set in a classic book serif and “here.” follows in a flowing italic, warm near-black on an ivory background printed edge to edge on matte paper. Framed in natural wood behind plexiglass and printed to order in the US, it suits an entryway, a family room or a child’s bedroom.',
  story = replace(story, 'in a bolder, magazine-style setting', 'in a larger, magazine-style setting'),
  details = array['Lettering: “You belong” in a classic serif, with “here.” in italic below it','Warm near-black lettering centered on an ivory background, with generous space around it','The ivory runs to the edge of the paper, so no white border shows inside the frame','Six sizes, from 12 × 16 in to 24 × 36 in']::text[],
  updated_at = now()
where slug = 'you-belong-here' and status = 'draft';

update public.shop_wall_art_designs set
  description = 'The same welcome, said with more presence. “You / belong / here.” is stacked on three lines in a high-contrast editorial serif, with “belong” set largest and a short rule underneath, warm near-black on an ivory background printed edge to edge on matte paper. Framed in natural wood behind plexiglass and printed to order in the US, it holds its own above an entryway console, in a living room or at the center of a wall of family photos.',
  details = array['Lettering: “You belong here.” stacked on three lines in a high-contrast serif, “belong” largest, with a short line underneath','Warm near-black lettering centered on an ivory background','The ivory runs to the edge of the paper, so no white border shows inside the frame','Six sizes, from 12 × 16 in to 24 × 36 in']::text[],
  seo_title = 'You Belong Here Framed Wall Art Print, Modern Editorial Serif',
  seo_description = '“You belong here.” stacked in a high-contrast editorial serif with a fine underline, on ivory, framed in natural wood. Modern entryway wall art in six sizes.',
  updated_at = now()
where slug = 'you-belong-here-editorial' and status = 'draft';
