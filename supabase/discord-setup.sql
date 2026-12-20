create table if not exists public.discord_server_config (
  id smallint primary key default 1 check (id = 1),
  guild_id text not null,
  guild_name text not null,
  role_id text not null,
  role_name text not null,
  channel_id text not null,
  channel_name text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null
);

alter table public.discord_server_config alter column role_id drop not null;
alter table public.discord_server_config alter column role_name drop not null;

alter table public.discord_server_config enable row level security;
revoke all on table public.discord_server_config from anon, authenticated;
grant all on table public.discord_server_config to service_role;

create table if not exists public.discord_post_rate_limits (
  discord_user_id text primary key,
  last_posted_at timestamptz not null
);

alter table public.discord_post_rate_limits enable row level security;
revoke all on table public.discord_post_rate_limits from anon, authenticated;
grant all on table public.discord_post_rate_limits to service_role;

create or replace function public.claim_discord_post(p_discord_user_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.discord_post_rate_limits (discord_user_id, last_posted_at)
  values (p_discord_user_id, now())
  on conflict (discord_user_id) do update
    set last_posted_at = excluded.last_posted_at
    where public.discord_post_rate_limits.last_posted_at <= now() - interval '30 seconds';

  return found;
end;
$$;

revoke all on function public.claim_discord_post(text) from public, anon, authenticated;
grant execute on function public.claim_discord_post(text) to service_role;
