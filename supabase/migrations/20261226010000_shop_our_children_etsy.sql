create table public.shop_etsy_our_children_orders (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,20}$'),
  receipt_id text not null check (receipt_id ~ '^[0-9]{1,20}$'),
  listing_id text not null references public.shop_etsy_listings(listing_id) check (listing_id = '4631935819'),
  quantity integer not null check (quantity > 0),
  payment_status text not null check (payment_status in ('paid','unpaid','canceled','refunded','shipped')),
  status text not null default 'review' check (status in ('review','submitting','drafted','failed','uncertain')),
  answers jsonb not null,
  variant jsonb,
  personalization jsonb,
  problems text[] not null,
  recipient jsonb,
  revision uuid not null default gen_random_uuid(),
  approved_by uuid,
  approved_at timestamptz,
  artwork_id uuid references public.shop_personalized_artwork(id),
  gelato_order_id text,
  error_code text,
  imported_at timestamptz not null default now()
);
alter table public.shop_etsy_our_children_orders enable row level security;
revoke all on public.shop_etsy_our_children_orders from public, anon, authenticated;
grant select, insert, update on public.shop_etsy_our_children_orders to service_role;

create function public.shop_etsy_our_children_claim(p_transaction text, p_revision uuid, p_user uuid, p_artwork uuid)
returns boolean language sql set search_path = '' as $$
  with claimed as (
    update public.shop_etsy_our_children_orders
    set status = 'submitting', approved_by = p_user, approved_at = now(), artwork_id = p_artwork
    where transaction_id = p_transaction and revision = p_revision and status = 'review'
      and payment_status = 'paid' and cardinality(problems) = 0
    returning 1
  )
  select exists (select 1 from claimed);
$$;
revoke all on function public.shop_etsy_our_children_claim(text, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.shop_etsy_our_children_claim(text, uuid, uuid, uuid) to service_role;
