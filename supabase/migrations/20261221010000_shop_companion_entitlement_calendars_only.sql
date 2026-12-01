-- A paid PHYSICAL order recorded a 'companion' entitlement row whatever it contained, so wall art (the
-- Family Values Poster, Family House Rules, Family Definition framed prints) and the mug got one too.
-- The row grants nothing today (companion access is by calendar slug, src/lib/companion.ts, and the
-- companion is free), but it mislabels those orders. Now only orders with a calendar or a product marked
-- includes_companion record it. Calendar orders are unchanged. Everything else in shop_mark_paid is
-- byte-for-byte the live definition (read 2026-12-01).
create or replace function public.shop_mark_paid(p_session text, p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  o public.shop_orders%rowtype;
  it record;
  new_flags text[] := '{}';
begin
  select * into o from public.shop_orders where stripe_session_id = p_session for update;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if o.payment_status not in ('pending', 'expired', 'canceled') then
    return jsonb_build_object('found', true, 'transitioned', false, 'order_id', o.id, 'payment_status', o.payment_status);
  end if;

  if p ->> 'order_id' is distinct from o.id::text
     or (p ->> 'subtotal_cents')::int is distinct from o.subtotal_cents
     or lower(p ->> 'currency') is distinct from o.currency then
    new_flags := array_append(new_flags, 'amount_mismatch');
  end if;
  if (p ->> 'livemode')::boolean is distinct from o.livemode then
    new_flags := array_append(new_flags, 'mode_mismatch');
  end if;

  if o.reservation = 'held' then
    update public.shop_orders set reservation = 'converted' where id = o.id;
  else
    -- Paid after the hold was released (very late webhook): take the stock again if it's there.
    for it in select i.product_id, sum(i.quantity) q
                from public.shop_order_items i join public.shop_products pr on pr.id = i.product_id and pr.kind = 'physical'
               where i.order_id = o.id group by i.product_id loop
      update public.shop_products set stock = stock - it.q, updated_at = now() where id = it.product_id and stock >= it.q;
      if not found then
        new_flags := array_append(new_flags, 'oversold');
      end if;
    end loop;
    update public.shop_orders set reservation = 'converted' where id = o.id;
  end if;

  update public.shop_orders set
    payment_status = 'paid',
    order_number = coalesce(order_number, nextval('public.shop_order_number_seq')::int),
    paid_at = now(),
    canceled_at = null,
    stripe_payment_intent_id = coalesce(p ->> 'payment_intent', stripe_payment_intent_id),
    livemode = coalesce((p ->> 'livemode')::boolean, livemode),
    email = p ->> 'email',
    customer_name = p ->> 'name',
    phone = p ->> 'phone',
    shipping_name = case when digital then null else p ->> 'shipping_name' end,
    shipping_address = case when digital then null else p -> 'shipping_address' end,
    shipping_method = case when digital then null else p ->> 'shipping_method' end,
    promotion_code = p ->> 'promotion_code',
    discount_cents = coalesce((p ->> 'discount_cents')::int, 0),
    shipping_cents = coalesce((p ->> 'shipping_cents')::int, 0),
    tax_cents = coalesce((p ->> 'tax_cents')::int, 0),
    total_cents = (p ->> 'total_cents')::int,
    fulfillment_status = case when digital then 'delivered' else fulfillment_status end,
    delivered_at = case when digital then coalesce(delivered_at, now()) else delivered_at end,
    flags = coalesce((select array_agg(distinct f order by f) from unnest(flags || new_flags) f), '{}'),
    updated_at = now()
  where id = o.id
  returning * into o;

  if o.email is not null then
    if o.digital then
      insert into public.shop_entitlements (email, order_id, kind, token, expires_at)
      values (lower(o.email), o.id, 'download', public.shop_new_token(), now() + make_interval(days => public.shop_download_days()))
      on conflict (order_id, kind) do nothing;
    elsif exists (select 1 from public.shop_order_items i join public.shop_products pr on pr.id = i.product_id
                   where i.order_id = o.id and (pr.includes_companion or i.product_slug like '%calendar%')) then
      insert into public.shop_entitlements (email, order_id) values (lower(o.email), o.id) on conflict (order_id, kind) do nothing;
    end if;
  end if;
  perform public.shop_event(o.id, 'paid', jsonb_build_object('total_cents', o.total_cents, 'flags', new_flags), 'stripe');
  return jsonb_build_object('found', true, 'transitioned', true, 'order_id', o.id, 'order_number', o.order_number, 'flags', new_flags);
end $function$;
