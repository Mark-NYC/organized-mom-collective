-- Family House Rules: manual (Etsy) order entry through /admin/house-rules (owner decision 2026-12-01:
-- no Etsy import yet). Manual entries reuse the owner-sample table and flow (render → private file →
-- Gelato DRAFT); an Etsy order number may be entered once only, so the same Etsy order can't create
-- two Gelato drafts. Additive and safe to re-run; nothing is switched on.
alter table public.shop_poster_samples
  add column if not exists external_reference text check (external_reference is null or external_reference ~ '^[A-Za-z0-9-]{1,40}$'),
  add column if not exists channel text not null default 'sample' check (channel in ('sample', 'etsy'));
create unique index if not exists shop_poster_samples_external_reference
  on public.shop_poster_samples (channel, external_reference) where external_reference is not null;
