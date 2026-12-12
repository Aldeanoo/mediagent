-- Idempotent migration for version upload tickets (`version_upload`).
-- A ticket binds the storage key a browser may PUT a finished video to with the content it will become a version of,
-- so a confirmation only accepts that key on that content (see apps/api/src/version-upload.ts).
-- Follows 004/005 conventions for `asset_uploads`: backend-only table, non-negative version, touch_updated_at trigger.

create table if not exists public.version_uploads (
  id text primary key check (id ~ '^dlv_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  content_id text generated always as (data->>'contentId') stored not null check (content_id ~ '^cnt_[0-9A-HJKMNP-TV-Z]{26}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' is not distinct from id),
  version integer not null default 1 check (version >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

create index if not exists version_uploads_business_id_idx
  on public.version_uploads (business_id);

alter table public.version_uploads enable row level security;
revoke all on public.version_uploads from public, anon, authenticated;
grant select on public.version_uploads to service_role;

drop trigger if exists touch_updated_at on public.version_uploads;
create trigger touch_updated_at
  before update on public.version_uploads
  for each row execute function public.mos_touch();

-- Extend the atomic RPC dispatcher of SupabaseRepo (last defined in 007_rule_attachments.sql) with ticket inserts.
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
    elsif o->>'op' = 'put' and o->>'entity' = 'version_upload' and o->>'expected' is null then
      insert into public.version_uploads(id, business_id, data) values (o->>'id', o->>'businessId', o->'data');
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
