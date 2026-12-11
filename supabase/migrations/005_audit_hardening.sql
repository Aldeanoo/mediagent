-- Idempotent hardening migration addressing audit findings from supabase & postgres skills:
-- 1. Move RLS membership helpers to non-exposed schema `mos_internal` and avoid double RLS evaluation per row.
-- 2. Index all foreign key columns and add partial indexes for multi-tenant job claiming and device revocation.
-- 3. Align `asset_uploads` with the rest of the schema (version check constraint + updated_at trigger).
-- 4. Enforce least-privilege grants across public tables and helper/trigger functions.

create schema if not exists mos_internal;
revoke all on schema mos_internal from public, anon;
grant usage on schema mos_internal to authenticated;

create or replace function mos_internal.user_organization_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select m.organization_id
  from public.members m
  where m.user_id = (select auth.uid());
$$;

create or replace function mos_internal.user_business_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select b.id
  from public.businesses b
  join public.members m on m.organization_id = b.organization_id
  where m.user_id = (select auth.uid());
$$;

revoke all on function mos_internal.user_organization_ids(), mos_internal.user_business_ids()
  from public, anon;
grant execute on function mos_internal.user_organization_ids(), mos_internal.user_business_ids()
  to authenticated;

-- Close the public schema SECURITY DEFINER RPC surface previously granted to authenticated.
revoke all on function public.mos_is_member(text) from public, anon, authenticated;

-- Replace organization_read policies to evaluate membership via a single InitPlan in mos_internal.
do $$
declare table_name text;
declare predicate text;
begin
  foreach table_name in array array[
    'organizations', 'members', 'businesses',
    'assets', 'campaigns', 'contents', 'revisions', 'deliverables', 'jobs',
    'notifications', 'devices', 'link_codes', 'publications', 'reports', 'calendar'
  ]
  loop
    predicate := case table_name
      when 'organizations' then 'id in (select mos_internal.user_organization_ids())'
      when 'members' then 'organization_id in (select mos_internal.user_organization_ids())'
      when 'businesses' then 'organization_id in (select mos_internal.user_organization_ids())'
      else 'business_id in (select mos_internal.user_business_ids())'
    end;
    execute format('drop policy if exists organization_read on public.%I', table_name);
    execute format(
      'create policy organization_read on public.%I for select to authenticated using (%s)',
      table_name, predicate
    );
    execute format('revoke all on public.%I from public', table_name);
  end loop;
end;
$$;

-- Missing foreign key indexes (JOINs, ON DELETE CASCADE and real API queries).
create index if not exists devices_business_id_id_idx
  on public.devices (business_id, id);
create index if not exists link_codes_business_id_idx
  on public.link_codes (business_id);
create index if not exists asset_uploads_business_id_idx
  on public.asset_uploads (business_id);
create index if not exists contents_business_campaign_idx
  on public.contents (business_id, campaign_id);
create index if not exists revisions_business_content_idx
  on public.revisions (business_id, content_id);
create index if not exists deliverables_business_revision_idx
  on public.deliverables (business_id, revision_id);
create index if not exists publications_business_content_idx
  on public.publications (business_id, content_id);
create index if not exists publications_business_revision_idx
  on public.publications (business_id, revision_id);

-- Partial indexes matching multi-tenant job claiming (mos_claim_device) and device revocation (mos_revoke_device).
create index if not exists jobs_business_claim_idx
  on public.jobs (business_id, type, updated_at, id)
  where status in ('queued', 'processing')
     or (status = 'failed' and data#>>'{error,retryable}' = 'true');
create index if not exists jobs_processing_claimed_by_idx
  on public.jobs (business_id, (data->>'claimedBy'))
  where status = 'processing';

-- Align public.asset_uploads with the other tables: non-negative version check + touch_updated_at trigger.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'asset_uploads_version_check'
      and conrelid = 'public.asset_uploads'::regclass
  ) then
    alter table public.asset_uploads
      add constraint asset_uploads_version_check check (version >= 0);
  end if;
end;
$$;

drop trigger if exists touch_updated_at on public.asset_uploads;
create trigger touch_updated_at
  before update on public.asset_uploads
  for each row execute function public.mos_touch();

-- Least privilege on trigger helpers and complete service_role read grants.
revoke all on function public.mos_touch(), public.mos_notify_job() from public, anon, authenticated;
grant execute on function public.mos_touch(), public.mos_notify_job() to service_role;
grant select on public.publications, public.reports to service_role;

notify pgrst, 'reload schema';
