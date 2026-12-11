-- Keep the existing snapshot membership policies and extend their natural keys.
delete from public.analytics_integrations where mode = 'oauth';

alter table public.analytics_daily_snapshots
  add column if not exists profile_key text not null default '',
  add column if not exists reading jsonb;

alter table public.analytics_post_snapshots
  add column if not exists profile_url text not null default '',
  add column if not exists is_own boolean,
  add column if not exists post_type text check (post_type in ('reel', 'video', 'short', 'post', 'carousel', 'story', 'live')),
  add column if not exists collected_date date;

update public.analytics_post_snapshots set collected_date = (captured_at at time zone 'UTC')::date
where collected_date is null;
alter table public.analytics_post_snapshots alter column collected_date set not null,
  alter column collected_date set default ((now() at time zone 'UTC')::date);

alter table public.analytics_daily_snapshots
  drop constraint if exists analytics_daily_snapshots_source_check,
  add constraint analytics_daily_snapshots_source_check check
    (source in ('oauth_api', 'public_api', 'csv_import', 'umami_api', 'extension', 'ytdlp', 'instaloader'));

alter table public.analytics_post_snapshots
  drop constraint if exists analytics_post_snapshots_source_check,
  add constraint analytics_post_snapshots_source_check check
    (source in ('oauth_api', 'public_api', 'csv_import', 'extension', 'ytdlp', 'instaloader'));

-- PostgreSQL truncates generated constraint names. Match their definitions.
do $$
declare old_key record;
begin
  for old_key in select conrelid::regclass as relation, conname
    from pg_constraint where contype = 'u'
      and ((conrelid = 'public.analytics_daily_snapshots'::regclass
            and pg_get_constraintdef(oid) = 'UNIQUE (business_id, provider, snapshot_date, source)')
        or (conrelid = 'public.analytics_post_snapshots'::regclass
            and pg_get_constraintdef(oid) = 'UNIQUE (business_id, provider, external_id, source)'))
  loop
    execute format('alter table %s drop constraint %I', old_key.relation, old_key.conname);
  end loop;
end $$;

create unique index if not exists analytics_daily_reading_key
  on public.analytics_daily_snapshots (business_id, provider, snapshot_date, source, profile_key);
create unique index if not exists analytics_post_reading_key
  on public.analytics_post_snapshots (business_id, provider, external_id, source, profile_url, collected_date);

alter table public.analytics_daily_snapshots
  alter column followers type bigint, alter column reach type bigint, alter column impressions type bigint,
  alter column views type bigint, alter column interactions type bigint, alter column likes type bigint,
  alter column comments type bigint, alter column shares type bigint, alter column saves type bigint;
alter table public.analytics_post_snapshots
  alter column reach type bigint, alter column impressions type bigint, alter column views type bigint,
  alter column interactions type bigint, alter column likes type bigint, alter column comments type bigint,
  alter column shares type bigint, alter column saves type bigint, alter column avg_watch_sec type double precision;

notify pgrst, 'reload schema';
