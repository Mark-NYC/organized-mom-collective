-- Product Studio: Gemini Listing Image Studio, public artwork preview (docs/shop/PRODUCT_STUDIO.md → Listing images).
--
-- studio_media          every customer-facing listing image of a design version: 10 Gemini slots + one REAL photo
--                       of the actual print (Etsy requires an unedited one). Files are uploaded straight to the
--                       private studio-assets bucket, measured by studio-admin, then reviewed by the owner against a
--                       per-slot checklist. Approval is the only way an image reaches Etsy, the website or Pinterest.
-- studio-public bucket  public JPEGs (website + Pinterest derivatives) copied there at approval, never before.
-- studio_public_designs() now also returns the website-licensed artwork outlines a version prints with (so the
--                       public preview draws registry artwork) and the approved gallery. A design whose artwork is
--                       not licensed for website use is not listed at all: you can't sell what you can't show.
-- Gemini output is never a print file: print files come only from the renderer (studio_files).

create table if not exists public.studio_media (
  id uuid primary key default gen_random_uuid(),
  design_slug text not null,
  version integer not null,
  slot text not null check (slot in ('hero', 'entryway', 'living-room', 'alt-lifestyle', 'closeup', 'frame-detail', 'size-comparison', 'personalization', 'options', 'gifting', 'real-photo')),
  source text not null check (source in ('gemini', 'real_photo')),
  -- Which prompt text made it (sha256 of the prompt as shown), so a stale image is visible when the plan changes.
  prompt_sha256 text check (prompt_sha256 ~ '^[0-9a-f]{64}$'),
  plan_version text,
  -- {path, sha256, type, w, h, bytes} for each part, measured by the server from the stored bytes.
  master jsonb not null,
  etsy jsonb not null,
  website jsonb not null,
  pinterest jsonb not null,
  alt_text text not null check (length(btrim(alt_text)) between 1 and 250),
  checks jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'replaced')),
  review jsonb,
  review_note text check (review_note is null or length(review_note) <= 1000),
  reviewed_by uuid,
  reviewed_at timestamptz,
  public_web text check (public_web is null or public_web ~ '^media/[a-z0-9-]+/v[0-9]{1,4}/[0-9a-f-]{36}-web-[0-9a-f]{12}\.jpg$'),
  public_pin text check (public_pin is null or public_pin ~ '^media/[a-z0-9-]+/v[0-9]{1,4}/[0-9a-f-]{36}-pin-[0-9a-f]{12}\.jpg$'),
  rank integer check (rank between 1 and 40),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (design_slug, version) references public.studio_design_versions(design_slug, version),
  check ((slot = 'real-photo') = (source = 'real_photo')),
  check (source = 'real_photo' or prompt_sha256 is not null),
  check ((status = 'approved') = (rank is not null)),
  check (status <> 'approved' or (public_web is not null and public_pin is not null and reviewed_by is not null)),
  check (jsonb_typeof(master) = 'object' and jsonb_typeof(etsy) = 'object' and jsonb_typeof(website) = 'object' and jsonb_typeof(pinterest) = 'object')
);
create unique index if not exists studio_media_one_approved_per_slot on public.studio_media (design_slug, version, slot) where status = 'approved';
create unique index if not exists studio_media_rank on public.studio_media (design_slug, version, rank) where status = 'approved';
create index if not exists studio_media_version on public.studio_media (design_slug, version);

-- The owner's visual verification: every item of the slot's checklist must be true (image-plan.ts GEMINI_CHECKS /
-- REAL_PHOTO_CHECKS; keep the two lists in step).
create or replace function public.studio_media_review_ok(p_source text, p_review jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select p_review is not null and jsonb_typeof(p_review) = 'object' and not exists (
    select 1 from unnest(case when p_source = 'real_photo'
      then array['real_unedited', 'matches_product', 'crop_safe', 'quality']
      else array['text_exact', 'artwork_exact', 'proportions', 'frame_spec', 'scale', 'crop_safe', 'no_false_claims', 'ai_artifacts', 'etsy_honest'] end) k
    where (p_review ->> k) is distinct from 'true');
$$;

create or replace function public.studio_media_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'studio_media_immutable'; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.review is not null or new.reviewed_by is not null or new.rank is not null or new.public_web is not null or new.public_pin is not null then
      raise exception 'studio_media_insert_pending_only';
    end if;
    return new;
  end if;
  -- The files, what made them and the server's measurements never change.
  if (new.id, new.design_slug, new.version, new.slot, new.source, new.prompt_sha256, new.plan_version, new.master, new.etsy, new.website, new.pinterest, new.checks, new.created_by, new.created_at)
     is distinct from (old.id, old.design_slug, old.version, old.slot, old.source, old.prompt_sha256, old.plan_version, old.master, old.etsy, old.website, old.pinterest, old.checks, old.created_by, old.created_at) then
    raise exception 'studio_media_immutable';
  end if;
  if old.status <> 'pending' and new.alt_text is distinct from old.alt_text then raise exception 'studio_media_immutable'; end if;
  if not ((old.status = 'pending' and new.status in ('pending', 'approved', 'rejected'))
       or (old.status = 'approved' and new.status in ('approved', 'replaced'))
       or (old.status = new.status)) then
    raise exception 'studio_media_bad_transition:%->%', old.status, new.status;
  end if;
  if old.status <> 'pending' and (new.review, new.review_note, new.reviewed_by, new.reviewed_at) is distinct from (old.review, old.review_note, old.reviewed_by, old.reviewed_at) then
    raise exception 'studio_media_review_locked';
  end if;
  if (old.public_web is not null and new.public_web is distinct from old.public_web) or (old.public_pin is not null and new.public_pin is distinct from old.public_pin) then
    raise exception 'studio_media_immutable';
  end if;
  if new.status = 'approved' and old.status = 'pending' and not public.studio_media_review_ok(new.source, new.review) then
    raise exception 'studio_media_review_incomplete';
  end if;
  return new;
end $$;
drop trigger if exists studio_media_guard on public.studio_media;
create trigger studio_media_guard before insert or update or delete on public.studio_media
  for each row execute function public.studio_media_guard();

-- Approve one image atomically: an earlier approved image in the same slot becomes 'replaced' and hands over its
-- place in the order; otherwise the image goes last. The public copies must already exist (studio-admin made them).
create or replace function public.studio_media_approve(p_id uuid, p_review jsonb, p_note text, p_user uuid, p_web text, p_pin text)
returns integer language plpgsql set search_path = '' as $$
declare m public.studio_media%rowtype; prev public.studio_media%rowtype; r integer;
begin
  select * into m from public.studio_media where id = p_id for update;
  if not found then raise exception 'studio_media_not_found'; end if;
  if m.status <> 'pending' then raise exception 'studio_media_not_pending'; end if;
  if not public.studio_media_review_ok(m.source, p_review) then raise exception 'studio_media_review_incomplete'; end if;
  select * into prev from public.studio_media where design_slug = m.design_slug and version = m.version and slot = m.slot and status = 'approved' for update;
  if found then
    r := prev.rank;
    update public.studio_media set status = 'replaced', rank = null where id = prev.id;
  else
    select coalesce(max(rank), 0) + 1 into r from public.studio_media where design_slug = m.design_slug and version = m.version and status = 'approved';
    if r > 40 then raise exception 'studio_media_too_many'; end if;
  end if;
  update public.studio_media set status = 'approved', rank = r, review = p_review, review_note = p_note, reviewed_by = p_user, reviewed_at = now(), public_web = p_web, public_pin = p_pin where id = p_id;
  return r;
end $$;

-- Set the order of a version's approved images (Etsy rank, website gallery order). p_ids must be exactly the
-- approved set. Two passes so the unique rank index never sees a clash mid-update.
create or replace function public.studio_media_reorder(p_slug text, p_version integer, p_ids uuid[])
returns void language plpgsql set search_path = '' as $$
declare approved uuid[]; i integer;
begin
  select coalesce(array_agg(id order by id), '{}') into approved from public.studio_media where design_slug = p_slug and version = p_version and status = 'approved';
  if cardinality(p_ids) > 20 or (select coalesce(array_agg(x order by x), '{}') from unnest(p_ids) x) is distinct from approved then
    raise exception 'studio_media_reorder_mismatch';
  end if;
  for i in 1 .. cardinality(p_ids) loop update public.studio_media set rank = 20 + i where id = p_ids[i]; end loop;
  for i in 1 .. cardinality(p_ids) loop update public.studio_media set rank = i where id = p_ids[i]; end loop;
end $$;

-- Public listing images: JPEG only, never more than 2 MB, written by studio-admin with the service key at approval.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('studio-public', 'studio-public', true) on conflict (id) do nothing;
    if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
      update storage.buckets set allowed_mime_types = array['image/jpeg'], file_size_limit = 2000000 where id = 'studio-public';
    end if;
  end if;
end $$;

alter table public.studio_media enable row level security;
revoke all on public.studio_media from public, anon, authenticated;
grant select, insert, update on public.studio_media to service_role;
revoke all on function public.studio_media_approve(uuid, jsonb, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.studio_media_approve(uuid, jsonb, text, uuid, text, text) to service_role;
revoke all on function public.studio_media_reorder(text, integer, uuid[]) from public, anon, authenticated;
grant execute on function public.studio_media_reorder(text, integer, uuid[]) to service_role;

-- ------------------------------------------------------------------ the public feed, with artwork and gallery

create or replace function public.studio_public_designs()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', d.slug, 'title', d.title, 'collection', d.collection, 'engine', v.engine, 'line', d.line,
      'design_version', d.slug || '@' || v.version, 'config_sha256', v.config_sha256, 'config', v.config,
      'story', d.listing ->> 'story', 'listing', d.listing,
      'sizes', (select jsonb_agg(jsonb_build_object('size', pv.size, 'variant_key', pv.variant_key, 'price_cents', pv.price_cents) order by pv.sort)
                  from public.shop_product_variants pv where pv.product_id = p.id and pv.enabled),
      'artwork', (select coalesce(jsonb_agg(jsonb_build_object('key', a.key, 'viewBox', a.meta -> 'viewBox', 'rule', a.meta ->> 'rule', 'path', a.meta ->> 'path', 'sha256', a.sha256) order by a.key), '[]'::jsonb)
                  from public.studio_asset_uses u join public.studio_assets a on a.kind = u.kind and a.key = u.key
                  where u.design_slug = d.slug and u.version = v.version and u.kind = 'artwork' and u.use = 'print'),
      'gallery', (select coalesce(jsonb_agg(jsonb_build_object('slot', m.slot, 'src', m.public_web, 'pin', m.public_pin, 'alt', m.alt_text) order by m.rank), '[]'::jsonb)
                  from public.studio_media m where m.design_slug = d.slug and m.version = v.version and m.status = 'approved'))
    order by d.slug), '[]'::jsonb)
  from public.studio_designs d
  join public.shop_products p on p.slug = d.slug and p.active
  join public.studio_design_versions v on v.design_slug = d.slug and v.version = d.live_version and v.approved_at is not null
  where exists (select 1 from public.shop_product_variants pv where pv.product_id = p.id and pv.enabled)
    -- Every artwork the print uses must be showable: approved, unretired, licensed for website use, with an outline.
    and not exists (select 1 from public.studio_asset_uses u join public.studio_assets a on a.kind = u.kind and a.key = u.key
                    where u.design_slug = d.slug and u.version = v.version and u.kind = 'artwork' and u.use = 'print'
                      and (a.approved_at is null or a.retired_at is not null or not ('website' = any(a.licensed_uses)) or a.meta ->> 'path' is null));
$$;
revoke all on function public.studio_public_designs() from public;
grant execute on function public.studio_public_designs() to anon, authenticated, service_role;
