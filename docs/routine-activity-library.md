# OMC activity registry

Source: src/data/routine-activity-library.ts. 50 stable activity IDs; 48 have candidate existing artwork, 21 have SVG candidates, two have no exact candidate (lights-out, help-sibling). The bedroom illustration for tidy-room and generic school notebook for homework require semantic review. The SVG README describes automated tracing, not brand approval. No icon has been visually approved in this audit.

## First poster review set

Morning: wake-up, make-bed, get-dressed, brush-teeth, comb-hair, wash-hands, eat-breakfast, fill-water-bottle, pack-school-bag, put-on-shoes.
After school: unpack-backpack, shoes-and-coat-away, eat-a-snack, homework, read-a-book, free-play, practice-music, feed-pets.
Bedtime: bath-or-shower, put-on-pajamas, clothes-in-hamper, lay-out-clothes, prayer-or-gratitude, screens-off, put-away-toys, lights-out. Shared activities such as brushing teeth have one ID and multiple categories.

## Approval gate

Review actual artwork on a contact sheet at equal optical size, check semantic clarity, consistent style, transparent background, no clipping or halos, and effective raster resolution at intended printed icon width (300 ppi target). Prefer a clean vector; do not automatically prefer a generic or poor trace over a specific raster. Check PDF rendering and physical proof. Mark approved and enable specific consumers only after review. Missing icons must not appear in the public picker.

## Integration

Paths are repository-relative. Resolve through a bundler or server asset loader; do not expose raw filesystem paths as URLs. Keep existing routine-line-icons, habit-library and responsibility definitions intact until an explicit migration. Existing IDs such as homework-and-reading, pajamas and clothes-away may represent related but not identical activities; do not silently merge or rewrite persisted IDs. New posters should use the registry and approvedPosterActivities(). Existing habit instructions and paid card content remain separate. No production UI or checkout changes in this commit.
