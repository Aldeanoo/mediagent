create table if not exists public.asset_uploads (
  id text primary key check (id ~ '^ast_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' is not distinct from id),
  version integer not null default 1,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.asset_uploads enable row level security;
revoke all on public.asset_uploads from public, anon, authenticated;
grant select on public.asset_uploads to service_role;

create or replace function public.mos_claim_device(p_types text[], p_device text, p_lease integer, p_business text)
returns setof public.jobs
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock_shared(813743292);
  perform 1 from public.devices where id = p_device and business_id = p_business and revoked_at is null for update;
  if not found then return; end if;
  update public.devices set last_seen_at = clock_timestamp()
    where id = p_device and (last_seen_at is null or last_seen_at < clock_timestamp() - interval '30 seconds');
  return query select * from public.claim_job(p_types,p_device,p_lease,array[p_business]);
end;
$$;

create or replace function public.mos_revoke_device(p_device text, p_business text)
returns setof public.devices
language plpgsql security definer set search_path = '' as $$
declare device public.devices%rowtype;
declare stamp text;
begin
  perform pg_advisory_xact_lock_shared(813743292);
  select * into device from public.devices where id = p_device and business_id = p_business for update;
  if not found then return; end if;
  if device.revoked_at is null then
    update public.devices set revoked_at = clock_timestamp(), version = version + 1
      where id = p_device returning * into device;
    stamp := to_char(device.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
    update public.jobs as j set version = j.version + 1,
      data = j.data || jsonb_build_object('leaseUntil', stamp, 'updatedAt', stamp)
      where j.business_id = p_business and j.status = 'processing' and j.data->>'claimedBy' = p_device;
  end if;
  return next device;
end;
$$;

-- Keep the existing entity dispatcher private and add the two backend-only operations.
do $$
begin
  if to_regprocedure('public.mos_commit_entity_ops(jsonb)') is null then
    alter function public.mos_commit_ops(jsonb) rename to mos_commit_entity_ops;
  end if;
end;
$$;
revoke all on function public.mos_commit_entity_ops(jsonb) from public, anon, authenticated, service_role;

create or replace function public.mos_commit_ops(p_ops jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare o jsonb;
declare base_ops jsonb := '[]'::jsonb;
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
