create or replace function public.mos_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'businesses' then
    if new.data is not distinct from old.data and new.version = old.version then return new; end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

do $migration$
begin
  if to_regclass('public.businesses') is not null then return; end if;

create table public.organizations (
  id text primary key check (id ~ '^org_[0-9A-HJKMNP-TV-Z]{26}$'),
  name text not null,
  version integer not null default 1 check (version >= 0),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.members (
  organization_id text not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  version integer not null default 1 check (version >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (organization_id, user_id)
);
create index members_user on public.members(user_id, organization_id);

create table public.businesses (
  id text primary key check (id ~ '^biz_[0-9A-HJKMNP-TV-Z]{26}$'),
  organization_id text not null references public.organizations(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' is not distinct from id and data->>'organizationId' is not distinct from organization_id),
  version integer not null default 1 check (version >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  brand jsonb not null default '{}' check (jsonb_typeof(brand) = 'object'),
  brand_version integer not null default 0 check (brand_version >= 0),
  brand_updated_at timestamptz not null default clock_timestamp(),
  preferences jsonb not null default '{"rules":[]}' check (jsonb_typeof(preferences) = 'object'),
  preferences_version integer not null default 0 check (preferences_version >= 0),
  preferences_updated_at timestamptz not null default clock_timestamp(),
  unique (organization_id, id)
);
create unique index businesses_slug on public.businesses(organization_id, (data->>'slug'));

-- Store Zod payloads intact. Ownership, concurrency and lookup fields remain relational.
do $$
declare spec record;
begin
  for spec in select * from (values
    ('assets', 'ast'), ('campaigns', 'cmp'), ('contents', 'cnt'),
    ('revisions', 'rev'), ('deliverables', 'dlv'), ('jobs', 'job'),
    ('notifications', 'ntf'), ('publications', 'pub'), ('reports', 'rpt'), ('calendar', 'biz')
  ) as t(name, prefix)
  loop
    execute format('create table public.%I (
      id text primary key check (id ~ %L),
      business_id text not null references public.businesses(id) on delete cascade,
      data jsonb not null check (jsonb_typeof(data) = ''object''),
      version integer not null default 1 check (version >= 0),
      updated_at timestamptz not null default clock_timestamp(),
      unique (business_id, id)
    )', spec.name, '^' || spec.prefix || '_[0-9A-HJKMNP-TV-Z]{26}$');
    execute format('create index on public.%I(business_id, updated_at)', spec.name);
    if spec.name <> 'calendar' then
      execute format('alter table public.%I add check (data->>''id'' is not distinct from id)', spec.name);
    end if;
  end loop;
end;
$$;

alter table public.calendar add check (id = business_id);
alter table public.contents add column campaign_id text generated always as (data->>'campaignId') stored not null,
  add foreign key (business_id, campaign_id) references public.campaigns(business_id, id);
alter table public.revisions add column content_id text generated always as (data->>'contentId') stored not null,
  add foreign key (business_id, content_id) references public.contents(business_id, id);
create unique index revisions_number on public.revisions(content_id, ((data->>'number')::integer));
alter table public.deliverables add column revision_id text generated always as (data->>'revisionId') stored not null,
  add foreign key (business_id, revision_id) references public.revisions(business_id, id);
alter table public.publications
  add column content_id text generated always as (data->>'contentId') stored not null,
  add column revision_id text generated always as (data->>'revisionId') stored not null,
  add foreign key (business_id, content_id) references public.contents(business_id, id),
  add foreign key (business_id, revision_id) references public.revisions(business_id, id);
create unique index publications_idempotency on public.publications(business_id, (data->>'idempotencyKey'));

create table public.devices (
  id text primary key check (id ~ '^dev_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  revoked_at timestamptz,
  version integer not null default 1 check (version >= 0),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.link_codes (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  version integer not null default 1 check (version >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

create function public.mos_is_member(organization text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.members m where m.organization_id = organization and m.user_id = (select auth.uid())
  );
$$;

revoke all on function public.mos_is_member(text) from public;
grant execute on function public.mos_is_member(text) to authenticated;

do $$
declare table_name text;
declare membership text;
begin
  foreach table_name in array array['organizations','members','businesses','assets','campaigns','contents',
    'revisions','deliverables','jobs','notifications','devices','link_codes','publications','reports','calendar']
  loop
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.mos_touch()', table_name);
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from anon, authenticated', table_name);
    membership := case table_name
      when 'organizations' then 'public.mos_is_member(id)'
      when 'members' then 'public.mos_is_member(organization_id)'
      when 'businesses' then 'public.mos_is_member(organization_id)'
      else format('exists (select 1 from public.businesses b where b.id = %I.business_id and public.mos_is_member(b.organization_id))', table_name)
    end;
    execute format('create policy organization_read on public.%I for select to authenticated using (%s)', table_name, membership);
    case table_name
      when 'devices' then
        grant select (id, business_id, name, revoked_at, version, updated_at) on public.devices to authenticated;
      when 'link_codes' then
        grant select (business_id, expires_at, used_at, version, updated_at) on public.link_codes to authenticated;
      else
        execute format('grant select on public.%I to authenticated', table_name);
    end case;
  end loop;
end;
$$;

alter publication supabase_realtime add table public.jobs, public.contents, public.revisions, public.notifications;
end;
$migration$;
