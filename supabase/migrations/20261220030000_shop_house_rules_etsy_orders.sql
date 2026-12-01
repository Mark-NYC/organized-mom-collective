-- Family House Rules: Etsy orders imported from the Etsy API (read-only) into an owner review queue.
-- One row per Etsy TRANSACTION (the line item; a receipt can hold several). The transaction id is the
-- primary key, so importing again never duplicates a row, and a row can be approved into at most one
-- Gelato draft: the draft's shop_poster_samples row carries external_reference 'tx-<transaction_id>' under
-- the existing unique (channel, external_reference) index. Nothing is sent to Gelato without the owner's
-- approval, and only as an unpaid DRAFT. Service role only (holds buyer addresses). Additive, safe to re-run.
create table if not exists public.shop_etsy_house_rules_orders (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,20}$'),
  receipt_id text not null check (receipt_id ~ '^[0-9]{1,20}$'),
  listing_id text check (listing_id is null or listing_id ~ '^[0-9]{1,20}$'),
  quantity integer not null default 1 check (quantity between 1 and 20),
  etsy_created_at timestamptz,
  -- needs_review: held (missing/invalid/unrecognized selections); ready: valid, waiting for the owner;
  -- approved: the owner approved and the draft is being created; drafted: Gelato draft exists;
  -- failed: Gelato refused (see error_code); cancelled: the owner set it aside.
  status text not null default 'needs_review' check (status in ('needs_review', 'ready', 'approved', 'drafted', 'failed', 'cancelled')),
  answers jsonb not null default '{}'::jsonb,
  raw_variations jsonb not null default '[]'::jsonb,
  personalization jsonb,
  variant_key text,
  problems jsonb not null default '[]'::jsonb,
  notes jsonb not null default '[]'::jsonb,
  recipient jsonb,
  -- set when the owner corrected a held order by hand on the review screen
  edited_by uuid,
  edited_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  sample_id uuid unique references public.shop_poster_samples(id),
  gelato_order_id text,
  error_code text,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_etsy_house_rules_orders_receipt on public.shop_etsy_house_rules_orders (receipt_id);
create index if not exists shop_etsy_house_rules_orders_status on public.shop_etsy_house_rules_orders (status, imported_at desc);
alter table public.shop_etsy_house_rules_orders enable row level security;
revoke all on public.shop_etsy_house_rules_orders from anon, authenticated;
grant select, insert, update on public.shop_etsy_house_rules_orders to service_role;

-- Atomic approval: exactly one caller moves a READY row to APPROVED (two clicks, two tabs).
create or replace function public.shop_etsy_house_rules_claim(p_transaction text, p_user uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  with c as (
    update public.shop_etsy_house_rules_orders
       set status = 'approved', approved_by = p_user, approved_at = now(), updated_at = now()
     where transaction_id = p_transaction and status = 'ready' and sample_id is null
    returning 1
  )
  select exists (select 1 from c);
$$;
revoke all on function public.shop_etsy_house_rules_claim(text, uuid) from public, anon, authenticated;
grant execute on function public.shop_etsy_house_rules_claim(text, uuid) to service_role;
