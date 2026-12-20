create table if not exists public.app_user_activity (
  user_key text primary key check (user_key ~ '^[0-9a-f]{64}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  login_count bigint not null default 0 check (login_count >= 0),
  download_count bigint not null default 0 check (download_count >= 0)
);

alter table public.app_user_activity enable row level security;
revoke all on table public.app_user_activity from anon, authenticated;
grant select, insert, update on table public.app_user_activity to service_role;

create or replace function public.record_app_login(p_user_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid analytics user key';
  end if;

  insert into public.app_user_activity (user_key, login_count)
  values (p_user_key, 1)
  on conflict (user_key) do update
    set last_seen_at = now(),
        login_count = public.app_user_activity.login_count + 1;
end;
$$;

revoke all on function public.record_app_login(text) from public, anon, authenticated;
grant execute on function public.record_app_login(text) to service_role;

create or replace function public.record_app_download(p_user_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid analytics user key';
  end if;

  insert into public.app_user_activity (user_key, download_count)
  values (p_user_key, 1)
  on conflict (user_key) do update
    set last_seen_at = now(),
        download_count = public.app_user_activity.download_count + 1;
end;
$$;

revoke all on function public.record_app_download(text) from public, anon, authenticated;
grant execute on function public.record_app_download(text) to service_role;

create or replace function public.get_app_usage_metrics()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'uniqueUsers', count(*) filter (where login_count > 0),
    'activeUsers30Days', count(*) filter (
      where last_seen_at >= now() - interval '30 days'
    ),
    'downloadRequests', coalesce(sum(download_count), 0),
    'uniqueDownloaders', count(*) filter (where download_count > 0)
  )
  from public.app_user_activity;
$$;

revoke all on function public.get_app_usage_metrics() from public, anon, authenticated;
grant execute on function public.get_app_usage_metrics() to service_role;
