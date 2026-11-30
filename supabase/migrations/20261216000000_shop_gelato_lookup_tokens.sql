-- Short-lived tokens for the read-only shop-gelato-catalog Edge Function.
-- Only the SHA-256 of a token is stored. Tokens grant catalog lookups only (no orders,
-- no customer data) and expire. Mint one in the SQL editor:
--   insert into public.shop_gelato_lookup_tokens(token_hash, expires_at)
--   values (encode(extensions.digest('<random 48-char token>','sha256'),'hex'), now() + interval '30 minutes');
create table if not exists public.shop_gelato_lookup_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null check (expires_at <= created_at + interval '24 hours'),
  created_at timestamptz not null default now()
);
alter table public.shop_gelato_lookup_tokens enable row level security;
revoke all on public.shop_gelato_lookup_tokens from anon, authenticated;
grant select, insert, delete on public.shop_gelato_lookup_tokens to service_role;

create or replace function public.shop_gelato_lookup_token_valid(p_hash text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shop_gelato_lookup_tokens where token_hash = p_hash and expires_at > now());
$$;
revoke all on function public.shop_gelato_lookup_token_valid(text) from public, anon, authenticated;
grant execute on function public.shop_gelato_lookup_token_valid(text) to service_role;
