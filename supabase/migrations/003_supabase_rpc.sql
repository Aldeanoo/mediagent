alter table public.jobs add column if not exists lease_seconds integer not null default 300 check (lease_seconds between 30 and 3600);
alter table public.devices add column if not exists last_seen_at timestamptz;
grant select (last_seen_at) on public.devices to authenticated;
grant select on public.organizations, public.members, public.businesses, public.assets, public.campaigns,
  public.contents, public.revisions, public.deliverables, public.jobs, public.notifications, public.devices,
  public.link_codes, public.calendar to service_role;
grant insert on public.link_codes to service_role;
grant update on public.jobs, public.devices to service_role;
grant insert on public.notifications to service_role;

create or replace function public.mos_clock(p_pull boolean default false) returns timestamptz
language plpgsql set search_path = '' as $$
begin
  if p_pull then perform pg_advisory_xact_lock(813743292); end if;
  return clock_timestamp();
end;
$$;

create or replace function public.mos_redeem_link(p_hash text, p_device_id text, p_name text, p_device_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare scope_id text;
begin
  update public.link_codes set used_at = clock_timestamp(), version = version + 1
    where id = p_hash and used_at is null and expires_at > clock_timestamp()
    returning business_id into scope_id;
  if not found then return null; end if;
  insert into public.devices(id,name,business_id,token_hash) values (p_device_id,p_name,scope_id,p_device_hash);
  return scope_id;
end;
$$;

create or replace function public.mos_claim_device(p_types text[], p_device text, p_lease integer, p_business text)
returns setof public.jobs
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.devices where id = p_device and business_id = p_business and revoked_at is null) then
    return;
  end if;
  update public.devices set last_seen_at = clock_timestamp()
    where id = p_device and revoked_at is null
      and (last_seen_at is null or last_seen_at < clock_timestamp() - interval '30 seconds');
  return query select * from public.claim_job(p_types,p_device,p_lease,array[p_business]);
end;
$$;

create or replace function public.mos_revoke_device(p_device text, p_business text)
returns setof public.devices
language sql security definer set search_path = '' as $$
  update public.devices set revoked_at = coalesce(revoked_at,clock_timestamp()),
    version = version + case when revoked_at is null then 1 else 0 end
    where id = p_device and business_id = p_business returning *;
$$;

-- PostgREST calls each RPC in one transaction. The API stages authenticated, schema-validated
-- writes and this allowlisted function rechecks their read versions before committing them.
create or replace function public.mos_commit_ops(p_ops jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare o jsonb;
declare entity text;
declare record_id text;
declare scope_id text;
declare table_name text;
declare vcol text;
declare dcol text;
declare owner_col text;
declare stamp_assignment text;
declare old_version integer;
declare expected integer;
declare ver integer;
declare data jsonb;
declare affected integer;
begin
  perform pg_advisory_xact_lock_shared(813743292);
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 2000 then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  for o in select value from jsonb_array_elements(p_ops) loop
    record_id := o->>'id';
    scope_id := o->>'businessId';
    if o->>'op' = 'organization' then
      insert into public.organizations(id,name) values (record_id,o->>'name');
      insert into public.members(organization_id,user_id,role) values (record_id,(o->>'userId')::uuid,'owner');
      continue;
    elsif o->>'op' = 'heartbeat_device' then
      update public.devices set last_seen_at = clock_timestamp()
        where id = record_id and revoked_at is null
          and (last_seen_at is null or last_seen_at < clock_timestamp() - interval '30 seconds');
      continue;
    end if;
    entity := o->>'entity';
    table_name := case entity
      when 'business' then 'businesses' when 'brand' then 'businesses' when 'preferences' then 'businesses'
      when 'asset' then 'assets' when 'campaign' then 'campaigns' when 'content' then 'contents'
      when 'revision' then 'revisions' when 'deliverable' then 'deliverables' when 'job' then 'jobs'
      when 'calendar' then 'calendar' when 'notification' then 'notifications' else null end;
    if table_name is null or o->>'op' not in ('check','put') then
      raise exception 'Invalid operation' using errcode = '22023';
    end if;
    vcol := case when entity in ('brand','preferences') then entity || '_version' else 'version' end;
    dcol := case when entity in ('brand','preferences') then entity else 'data' end;
    expected := (o->>'expected')::integer;
    if o->>'op' = 'check' then
      execute format('select %I from public.%I where id = $1 for update', vcol, table_name)
        into old_version using record_id;
      if entity in ('brand','preferences') and old_version = 0 then old_version := null; end if;
      if old_version is distinct from expected then raise exception 'Version changed' using errcode = '40001'; end if;
      if entity = 'job' and (o->>'leaseUntil')::timestamptz <= clock_timestamp() then
        raise exception 'Lease expired' using errcode = '40001';
      end if;
      continue;
    end if;
    ver := coalesce(expected,0) + 1;
    data := o->'data';
    if expected is null and entity not in ('brand','preferences') then
      owner_col := case when entity = 'business' then 'organization_id' else 'business_id' end;
      execute format('insert into public.%I (id,%I,version,data) values ($1,$2,$3,$4) on conflict do nothing', table_name, owner_col)
        using record_id, case when entity = 'business' then data->>'organizationId' else scope_id end, ver, data;
    else
      owner_col := case when table_name = 'businesses' then 'id' else 'business_id' end;
      stamp_assignment := case when entity in ('brand','preferences') then format(', %I = clock_timestamp()', entity || '_updated_at') else '' end;
      execute format('update public.%I set %I = $1, %I = $2%s where id = $3 and %I = $4 and %I = $5',
        table_name,dcol,vcol,stamp_assignment,owner_col,vcol)
        using data,ver,record_id,scope_id,coalesce(expected,0);
    end if;
    get diagnostics affected = row_count;
    if affected <> 1 then
      if expected is null and entity not in ('business','job','brand','preferences') then
        execute format('select version from public.%I where id = $1',table_name) into old_version using record_id;
        if old_version is null then raise exception 'Duplicate record' using errcode = '23505'; end if;
      end if;
      raise exception 'Version changed' using errcode = '40001';
    end if;
  end loop;
end;
$$;

revoke all on function public.mos_clock(boolean), public.mos_redeem_link(text,text,text,text),
  public.mos_claim_device(text[],text,integer,text), public.mos_revoke_device(text,text),
  public.mos_commit_ops(jsonb) from public, anon, authenticated;
grant execute on function public.mos_clock(boolean), public.mos_redeem_link(text,text,text,text),
  public.mos_claim_device(text[],text,integer,text), public.mos_revoke_device(text,text),
  public.mos_commit_ops(jsonb) to service_role;
notify pgrst, 'reload schema';
