-- Idempotent analytics & integrations migration:
-- 1. Server-only OAuth/Umami credentials stored in `analytics_integrations.secrets` (never granted to authenticated/anon).
-- 2. Normalized daily & per-post social/web snapshots with composite FKs to businesses and contents.
-- 3. RLS via `mos_internal.user_business_ids()` matching 005_audit_hardening.sql.
-- 4. Indexes on every foreign key and primary query access path.

create table if not exists public.analytics_integrations (
  id text primary key check (id ~ '^int_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  provider text not null check (provider in ('instagram', 'facebook', 'meta', 'tiktok', 'youtube', 'google_business', 'x', 'linkedin', 'umami')),
  status text not null check (status in ('connected', 'public_only', 'disconnected', 'not_configured', 'error')),
  mode text not null check (mode in ('oauth', 'public_api_key', 'csv_import', 'umami_cloud', 'umami_self_hosted', 'none')),
  account_id text,
  account_handle text,
  account_name text,
  config jsonb not null default '{}' check (jsonb_typeof(config) = 'object'),
  secrets jsonb not null default '{}' check (jsonb_typeof(secrets) = 'object'),
  last_sync_at timestamptz,
  last_error text,
  version integer not null default 1 check (version >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (business_id, provider)
);

create table if not exists public.analytics_daily_snapshots (
  id text primary key check (id ~ '^snp_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  provider text not null check (provider in ('instagram', 'facebook', 'meta', 'tiktok', 'youtube', 'google_business', 'x', 'linkedin', 'umami')),
  source text not null check (source in ('oauth_api', 'public_api', 'csv_import', 'umami_api')),
  snapshot_date date not null,
  followers integer check (followers is null or followers >= 0),
  reach integer check (reach is null or reach >= 0),
  impressions integer check (impressions is null or impressions >= 0),
  views integer check (views is null or views >= 0),
  interactions integer check (interactions is null or interactions >= 0),
  likes integer check (likes is null or likes >= 0),
  comments integer check (comments is null or comments >= 0),
  shares integer check (shares is null or shares >= 0),
  saves integer check (saves is null or saves >= 0),
  retention_pct numeric(5,2) check (retention_pct is null or (retention_pct >= 0 and retention_pct <= 100)),
  captured_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (business_id, provider, snapshot_date, source)
);

create table if not exists public.analytics_post_snapshots (
  id text primary key check (id ~ '^snp_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  content_id text,
  provider text not null check (provider in ('instagram', 'facebook', 'tiktok', 'youtube', 'google_business', 'x', 'linkedin')),
  source text not null check (source in ('oauth_api', 'public_api', 'csv_import')),
  external_id text not null,
  title text not null,
  url text,
  published_at timestamptz,
  reach integer check (reach is null or reach >= 0),
  impressions integer check (impressions is null or impressions >= 0),
  views integer check (views is null or views >= 0),
  interactions integer check (interactions is null or interactions >= 0),
  likes integer check (likes is null or likes >= 0),
  comments integer check (comments is null or comments >= 0),
  shares integer check (shares is null or shares >= 0),
  saves integer check (saves is null or saves >= 0),
  retention_pct numeric(5,2) check (retention_pct is null or (retention_pct >= 0 and retention_pct <= 100)),
  avg_watch_sec numeric(10,2) check (avg_watch_sec is null or avg_watch_sec >= 0),
  captured_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (business_id, provider, external_id, source),
  constraint analytics_post_snapshots_business_id_content_id_fkey
    foreign key (business_id, content_id) references public.contents(business_id, id) on delete set null (content_id)
);

-- Upgrade installations that originally nulled both columns when a piece was deleted.
do $$
begin
  if exists (
    select from pg_constraint
    where conrelid = 'public.analytics_post_snapshots'::regclass
      and conname = 'analytics_post_snapshots_business_id_content_id_fkey'
      and confdelsetcols is null
  ) then
    alter table public.analytics_post_snapshots
      drop constraint analytics_post_snapshots_business_id_content_id_fkey,
      add constraint analytics_post_snapshots_business_id_content_id_fkey
        foreign key (business_id, content_id) references public.contents(business_id, id) on delete set null (content_id);
  end if;
end;
$$;

-- Indexes on all FKs and query patterns. The integrations unique key already covers its FK.
create index if not exists analytics_daily_snapshots_business_date_idx
  on public.analytics_daily_snapshots (business_id, snapshot_date desc, provider);

create index if not exists analytics_post_snapshots_business_published_idx
  on public.analytics_post_snapshots (business_id, provider, published_at desc);

create index if not exists analytics_post_snapshots_business_content_idx
  on public.analytics_post_snapshots (business_id, content_id);

-- Updated-at triggers
drop trigger if exists touch_updated_at on public.analytics_integrations;
create trigger touch_updated_at
  before update on public.analytics_integrations
  for each row execute function public.mos_touch();

drop trigger if exists touch_updated_at on public.analytics_daily_snapshots;
create trigger touch_updated_at
  before update on public.analytics_daily_snapshots
  for each row execute function public.mos_touch();

drop trigger if exists touch_updated_at on public.analytics_post_snapshots;
create trigger touch_updated_at
  before update on public.analytics_post_snapshots
  for each row execute function public.mos_touch();

-- Row Level Security (InitPlan membership check via mos_internal)
do $$
declare tbl text;
begin
  foreach tbl in array array[
    'analytics_integrations',
    'analytics_daily_snapshots',
    'analytics_post_snapshots'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on public.%I from public, anon, authenticated', tbl);
    execute format('drop policy if exists organization_read on public.%I', tbl);
    execute format(
      'create policy organization_read on public.%I for select to authenticated using (business_id in (select mos_internal.user_business_ids()))',
      tbl
    );
  end loop;
end;
$$;

-- Least-privilege grants: authenticated can NEVER read analytics_integrations.secrets
grant select (
  id, business_id, provider, status, mode, account_id, account_handle, account_name,
  config, last_sync_at, last_error, version, created_at, updated_at
) on public.analytics_integrations to authenticated;

grant select on public.analytics_daily_snapshots, public.analytics_post_snapshots to authenticated;

grant select, insert, update, delete
  on public.analytics_integrations, public.analytics_daily_snapshots, public.analytics_post_snapshots
  to service_role;

notify pgrst, 'reload schema';
