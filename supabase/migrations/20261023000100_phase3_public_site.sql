-- Phase 3 / Module 1: public website back end (news, ribbon, contact/demo requests) and the platform activity log.
--
-- * Public (anonymous) visitors can reach ONLY the narrow functions p3_public_news / p3_public_news_item /
--   p3_public_ribbon / p3_submit_contact. They have no table access, and the functions return only published fields.
-- * News and contact administration is for platform administrators (is_platform_admin()), through functions only.
-- * platform_events is the operator-level activity history (no client data, no record contents).
-- * Contact requests are stored, never emailed: no mail provider is configured, so notify_status stays
--   'not_configured' and the UI says so. Spam controls: honeypot, minimum fill time, per-IP and per-email limits.
begin;

create table if not exists public.platform_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_platform_events_created on public.platform_events (created_at desc);
alter table public.platform_events enable row level security;
drop policy if exists "p3 platform events admin read" on public.platform_events;
create policy "p3 platform events admin read" on public.platform_events for select using (public.is_platform_admin());

create or replace function public.p3_platform_events_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    raise exception 'Platform events are written by the system and cannot be changed' using errcode = 'P0001'; end if;
  if tg_op in ('UPDATE','DELETE') then
    raise exception 'Platform events are append-only' using errcode = 'P0001'; end if;
  return new;
end; $$;
drop trigger if exists platform_events_guard on public.platform_events;
create trigger platform_events_guard before insert or update or delete on public.platform_events for each row execute function public.p3_platform_events_guard();

create or replace function public.p3_platform_log(p_action text, p_entity_type text, p_entity_id uuid, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.platform_events (actor_id, action, entity_type, entity_id, detail)
  values (auth.uid(), left(p_action, 60), left(p_entity_type, 60), p_entity_id, coalesce(p_detail, '{}'::jsonb));
end; $$;

-- ---------------------------------------------------------------- news
create table if not exists public.news_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  summary text not null default '',
  body text not null default '',
  category text not null default 'product',
  status text not null default 'draft',
  author_name text,
  link_url text,
  link_label text,
  publish_date timestamptz,
  show_in_ribbon boolean not null default false,
  ribbon_order integer not null default 100,
  ribbon_expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_slug check (slug ~ '^[a-z0-9][a-z0-9-]{2,79}$'),
  constraint news_category check (category in ('product','release','security','maintenance','announcement')),
  constraint news_status check (status in ('draft','published','unpublished','archived')),
  constraint news_link check (link_url is null or link_url ~ '^(https://|/)[^\s]*$'),
  constraint news_lengths check (char_length(title) <= 160 and char_length(summary) <= 400 and char_length(body) <= 20000)
);
create index if not exists idx_news_public on public.news_items (status, publish_date desc);
alter table public.news_items enable row level security;
drop policy if exists "p3 news admin read" on public.news_items;
create policy "p3 news admin read" on public.news_items for select using (public.is_platform_admin());

create or replace function public.p3_news_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    raise exception 'News changes only through the news functions' using errcode = 'P0001'; end if;
  if tg_op = 'DELETE' then
    raise exception 'News items are archived, not deleted' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and old.status is distinct from new.status and not (
       (old.status = 'draft' and new.status in ('published','archived')) or
       (old.status = 'published' and new.status in ('unpublished','archived')) or
       (old.status = 'unpublished' and new.status in ('published','draft','archived')) or
       (old.status = 'archived' and new.status = 'draft')) then
    raise exception 'Illegal news transition % -> %', old.status, new.status using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end; $$;
drop trigger if exists news_items_guard on public.news_items;
create trigger news_items_guard before insert or update or delete on public.news_items for each row execute function public.p3_news_guard();

create or replace function public.p3_news_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.p3_platform_log('news_created', 'news_items', new.id, jsonb_build_object('title', left(new.title, 120)));
  elsif old.status is distinct from new.status then
    perform public.p3_platform_log('news_' || new.status, 'news_items', new.id, jsonb_build_object('title', left(new.title, 120), 'from', old.status));
  else
    perform public.p3_platform_log('news_edited', 'news_items', new.id, jsonb_build_object('title', left(new.title, 120)));
  end if;
  return new;
end; $$;
drop trigger if exists news_items_log on public.news_items;
create trigger news_items_log after insert or update on public.news_items for each row execute function public.p3_news_log();

create or replace function public.p3_news_save(
  p_id uuid, p_slug text, p_title text, p_summary text, p_body text, p_category text, p_author text,
  p_link_url text, p_link_label text, p_show_in_ribbon boolean, p_ribbon_order integer, p_ribbon_expires_at timestamptz, p_publish_date timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Not permitted' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_title, ''))) < 3 then raise exception 'A title is required'; end if;
  if p_id is null then
    insert into public.news_items (slug, title, summary, body, category, author_name, link_url, link_label, show_in_ribbon, ribbon_order, ribbon_expires_at, publish_date, created_by, updated_by)
    values (lower(btrim(p_slug)), btrim(p_title), btrim(coalesce(p_summary, '')), coalesce(p_body, ''), p_category, nullif(btrim(coalesce(p_author, '')), ''),
            nullif(btrim(coalesce(p_link_url, '')), ''), nullif(btrim(coalesce(p_link_label, '')), ''), coalesce(p_show_in_ribbon, false),
            coalesce(p_ribbon_order, 100), p_ribbon_expires_at, p_publish_date, auth.uid(), auth.uid())
    returning id into v_id;
  else
    update public.news_items set slug = lower(btrim(p_slug)), title = btrim(p_title), summary = btrim(coalesce(p_summary, '')), body = coalesce(p_body, ''),
           category = p_category, author_name = nullif(btrim(coalesce(p_author, '')), ''), link_url = nullif(btrim(coalesce(p_link_url, '')), ''),
           link_label = nullif(btrim(coalesce(p_link_label, '')), ''), show_in_ribbon = coalesce(p_show_in_ribbon, false), ribbon_order = coalesce(p_ribbon_order, 100),
           ribbon_expires_at = p_ribbon_expires_at, publish_date = p_publish_date, updated_by = auth.uid()
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'News item not found'; end if;
  end if;
  return v_id;
end; $$;

create or replace function public.p3_news_set_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare n public.news_items%rowtype;
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Not permitted' using errcode = '42501'; end if;
  select * into n from public.news_items where id = p_id for update;
  if not found then raise exception 'News item not found'; end if;
  if p_status = 'published' and (length(btrim(n.summary)) < 10 or length(btrim(n.body)) < 20) then
    raise exception 'A summary and a body are required before publishing'; end if;
  update public.news_items set status = p_status, publish_date = case when p_status = 'published' then coalesce(publish_date, now()) else publish_date end,
         updated_by = auth.uid() where id = p_id;
end; $$;

create or replace function public.p3_public_news(p_limit integer default 50)
returns table (slug text, title text, summary text, category text, author_name text, published_at timestamptz, link_url text, link_label text)
language sql stable security definer set search_path = public as $$
  select n.slug, n.title, n.summary, n.category, n.author_name, n.publish_date, n.link_url, n.link_label
    from public.news_items n where n.status = 'published' and n.publish_date <= now()
   order by n.publish_date desc limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

create or replace function public.p3_public_news_item(p_slug text)
returns table (slug text, title text, summary text, body text, category text, author_name text, published_at timestamptz, link_url text, link_label text)
language sql stable security definer set search_path = public as $$
  select n.slug, n.title, n.summary, n.body, n.category, n.author_name, n.publish_date, n.link_url, n.link_label
    from public.news_items n where n.slug = p_slug and n.status = 'published' and n.publish_date <= now();
$$;

create or replace function public.p3_public_ribbon()
returns table (slug text, title text, category text)
language sql stable security definer set search_path = public as $$
  select n.slug, n.title, n.category
    from public.news_items n
   where n.status = 'published' and n.publish_date <= now() and n.show_in_ribbon
     and (n.ribbon_expires_at is null or n.ribbon_expires_at > now())
   order by n.ribbon_order asc, n.publish_date desc limit 8;
$$;

-- ---------------------------------------------------------------- contact / demo requests
create table if not exists public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'contact',
  name text not null,
  email text not null,
  company text,
  message text not null,
  status text not null default 'received',
  notify_status text not null default 'not_configured',
  ip_hash text,
  internal_note text,
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint contact_kind check (kind in ('contact','demo')),
  constraint contact_status check (status in ('received','in_progress','answered','closed','spam')),
  constraint contact_notify check (notify_status in ('not_configured','sent','failed'))
);
create index if not exists idx_contact_created on public.contact_requests (created_at desc);
create index if not exists idx_contact_ip on public.contact_requests (ip_hash, created_at desc);
alter table public.contact_requests enable row level security;
drop policy if exists "p3 contact admin read" on public.contact_requests;
create policy "p3 contact admin read" on public.contact_requests for select using (public.is_platform_admin());

create or replace function public.p3_contact_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    raise exception 'Contact requests change only through the contact functions' using errcode = 'P0001'; end if;
  if tg_op = 'DELETE' then raise exception 'Contact requests are retained' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (new.name, new.email, new.company, new.message, new.kind, new.ip_hash, new.created_at)
       is distinct from (old.name, old.email, old.company, old.message, old.kind, old.ip_hash, old.created_at) then
    raise exception 'The submitted content of a request cannot be edited' using errcode = 'P0001'; end if;
  return new;
end; $$;
drop trigger if exists contact_requests_guard on public.contact_requests;
create trigger contact_requests_guard before insert or update or delete on public.contact_requests for each row execute function public.p3_contact_guard();

-- Public submission. Returns the reference to show the sender. Raises plain codes the app maps to messages.
create or replace function public.p3_submit_contact(
  p_kind text, p_name text, p_email text, p_company text, p_message text, p_ip_hash text, p_website text, p_elapsed_ms integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_email text := lower(btrim(coalesce(p_email, ''))); v_spam boolean := false;
begin
  if p_kind not in ('contact','demo') then raise exception 'invalid_request'; end if;
  if length(btrim(coalesce(p_name, ''))) < 2 or length(p_name) > 120 then raise exception 'invalid_name'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'invalid_email'; end if;
  if length(btrim(coalesce(p_message, ''))) < 10 or length(p_message) > 4000 then raise exception 'invalid_message'; end if;
  if length(coalesce(p_company, '')) > 160 then raise exception 'invalid_company'; end if;
  -- rate limits count genuine attempts from the same network/address
  if p_ip_hash is not null and (select count(*) from public.contact_requests where ip_hash = p_ip_hash and created_at > now() - interval '1 hour' and status <> 'spam') >= 5 then
    raise exception 'rate_limited'; end if;
  if (select count(*) from public.contact_requests where lower(email) = v_email and created_at > now() - interval '24 hours' and status <> 'spam') >= 3 then
    raise exception 'rate_limited'; end if;
  -- bots: a filled honeypot or an implausibly fast submit is stored as spam and never reaches the inbox
  if length(coalesce(p_website, '')) > 0 or coalesce(p_elapsed_ms, 0) < 2500 then v_spam := true; end if;
  insert into public.contact_requests (id, kind, name, email, company, message, status, ip_hash)
  values (v_id, p_kind, btrim(p_name), v_email, nullif(btrim(coalesce(p_company, '')), ''), btrim(p_message), case when v_spam then 'spam' else 'received' end, p_ip_hash);
  return jsonb_build_object('reference', upper(left(replace(v_id::text, '-', ''), 8)), 'recorded', not v_spam);
end; $$;

create or replace function public.p3_contact_set_status(p_id uuid, p_status text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Not permitted' using errcode = '42501'; end if;
  if p_status not in ('received','in_progress','answered','closed','spam') then raise exception 'Unknown status'; end if;
  update public.contact_requests set status = p_status, internal_note = coalesce(nullif(btrim(p_note), ''), internal_note), handled_by = auth.uid(), handled_at = now() where id = p_id;
  if not found then raise exception 'Request not found'; end if;
  perform public.p3_platform_log('contact_' || p_status, 'contact_requests', p_id, '{}'::jsonb);
end; $$;

do $$
declare f text;
begin
  foreach f in array array['p3_platform_events_guard()', 'p3_platform_log(text, text, uuid, jsonb)', 'p3_news_guard()', 'p3_news_log()', 'p3_contact_guard()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['p3_news_save(uuid, text, text, text, text, text, text, text, text, boolean, integer, timestamptz, timestamptz)',
                           'p3_news_set_status(uuid, text)', 'p3_contact_set_status(uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['p3_public_news(integer)', 'p3_public_news_item(text)', 'p3_public_ribbon()',
                           'p3_submit_contact(text, text, text, text, text, text, text, integer)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

commit;
