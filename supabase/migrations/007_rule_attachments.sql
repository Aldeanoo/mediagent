-- Idempotent migration for business rule visual attachments (`rule.attachments[]`).
-- Follows 005_audit_hardening.sql conventions: InitPlan RLS via mos_internal.user_business_ids(),
-- FK & query indexes, non-negative version check, touch_updated_at trigger, least-privilege grants.

create table if not exists public.rule_attachments (
  id text primary key check (id ~ '^att_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  rule_id text generated always as (data->>'ruleId') stored not null check (rule_id ~ '^rul_[0-9A-HJKMNP-TV-Z]{26}$'),
  kind text generated always as (coalesce(data->>'kind', 'reference')) stored not null check (kind in ('do', 'dont', 'reference')),
  object_key text generated always as (data->>'objectKey') stored not null,
  status text generated always as (coalesce(data->>'status', 'pending')) stored not null check (status in ('pending', 'confirmed', 'deleted')),
  data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' is not distinct from id),
  version integer not null default 1 check (version >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (business_id, id)
);

-- Foreign key & lookup indexes
create index if not exists rule_attachments_business_id_updated_idx
  on public.rule_attachments (business_id, updated_at);
create index if not exists rule_attachments_business_rule_idx
  on public.rule_attachments (business_id, rule_id);
create index if not exists rule_attachments_confirmed_idx
  on public.rule_attachments (business_id, rule_id)
  where status = 'confirmed';

-- Row Level Security (InitPlan membership check via mos_internal)
alter table public.rule_attachments enable row level security;
revoke all on public.rule_attachments from public, anon, authenticated;
grant select on public.rule_attachments to authenticated, service_role;

drop policy if exists organization_read on public.rule_attachments;
create policy organization_read
  on public.rule_attachments
  for select
  to authenticated
  using (business_id in (select mos_internal.user_business_ids()));

-- Updated-at trigger
drop trigger if exists touch_updated_at on public.rule_attachments;
create trigger touch_updated_at
  before update on public.rule_attachments
  for each row execute function public.mos_touch();

-- Extend atomic RPC dispatcher for SupabaseRepo to support rule_attachment writes
create or replace function public.mos_commit_ops(p_ops jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare o jsonb;
declare base_ops jsonb := '[]'::jsonb;
declare expected_ver integer;
declare next_ver integer;
begin
  perform pg_advisory_xact_lock_shared(813743292);
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 2000 then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  for o in select value from jsonb_array_elements(p_ops) loop
    if o->>'op' = 'active_device' then
      perform 1 from public.devices where id = o->>'id' and business_id = o->>'businessId' and revoked_at is null for update;
      if not found then raise exception 'Device revoked' using errcode = '40001'; end if;
    elsif o->>'op' = 'put' and o->>'entity' = 'asset_upload' and o->>'expected' is null then
      insert into public.asset_uploads(id, business_id, data) values (o->>'id', o->>'businessId', o->'data');
    elsif o->>'op' = 'put' and o->>'entity' = 'rule_attachment' then
      if o->>'expected' is null then
        insert into public.rule_attachments(id, business_id, data, version)
        values (o->>'id', o->>'businessId', o->'data', 1);
      else
        expected_ver := (o->>'expected')::integer;
        next_ver := expected_ver + 1;
        update public.rule_attachments
        set data = o->'data', version = next_ver, updated_at = clock_timestamp()
        where id = o->>'id' and business_id = o->>'businessId' and version = expected_ver;
        if not found then
          raise exception 'Version conflict on rule_attachment %', o->>'id' using errcode = '40001';
        end if;
      end if;
    else
      base_ops := base_ops || jsonb_build_array(o);
    end if;
  end loop;
  if jsonb_array_length(base_ops) > 0 then perform public.mos_commit_entity_ops(base_ops); end if;
end;
$$;

revoke all on function public.mos_commit_ops(jsonb) from public, anon, authenticated;
grant execute on function public.mos_commit_ops(jsonb) to service_role;

notify pgrst, 'reload schema';
