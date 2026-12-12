-- Archivo para el SQL Editor. Equivalente a 014_style_references.sql.
-- Apply after 013_version_uploads.sql. Styles use the existing versioned preferences row.
create table if not exists public.style_references (
  id text primary key check (id ~ '^ref_[0-9A-HJKMNP-TV-Z]{26}$'),
  business_id text not null references public.businesses(id) on delete cascade,
  data jsonb not null check (
    jsonb_typeof(data) = 'object'
    and data->>'id' is not distinct from id
    and (not (data ? 'reference') or (
      data#>>'{reference,id}' is not distinct from id
      and data#>>'{reference,businessId}' is not distinct from business_id
    ))
    and (not (data ? 'deletedAt') or not (data ? 'reference' or data ? 'upload' or data ? 'jobId'))
  ),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create index if not exists style_references_business_stamp_idx
  on public.style_references (business_id, updated_at, id);

alter table public.style_references enable row level security;
revoke all on public.style_references from public, anon, authenticated;
grant select on public.style_references to authenticated;
grant select, insert, update on public.style_references to service_role;
drop policy if exists organization_read on public.style_references;
create policy organization_read on public.style_references
  for select to authenticated
  using (business_id in (select mos_internal.user_business_ids()) and data ? 'reference' and not (data ? 'deletedAt'));

drop trigger if exists touch_updated_at on public.style_references;
create trigger touch_updated_at before update on public.style_references
  for each row execute function public.mos_touch();

-- Delegate the existing entities to the installed RPC in the same transaction.
-- This leaves the dispatcher for 013 and earlier migrations intact.
create or replace function public.mos_commit_style_ops(p_ops jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  operation jsonb;
  remaining jsonb := '[]'::jsonb;
  expected integer;
  actual integer;
begin
  perform pg_advisory_xact_lock_shared(813743292);
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 2000 then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  for operation in select value from jsonb_array_elements(p_ops) loop
    if operation->>'entity' is distinct from 'style_reference' then
      remaining := remaining || jsonb_build_array(operation);
      continue;
    end if;
    expected := (operation->>'expected')::integer;
    if operation->>'op' = 'check' then
      select version into actual from public.style_references
        where id = operation->>'id' for update;
      if actual is distinct from expected then
        raise exception 'Style reference version conflict' using errcode = '40001';
      end if;
    elsif operation->>'op' = 'put' then
      if expected is null then
        insert into public.style_references (id, business_id, data)
          values (operation->>'id', operation->>'businessId', operation->'data');
      else
        update public.style_references
          set data = operation->'data', version = expected + 1
          where id = operation->>'id' and business_id = operation->>'businessId' and version = expected;
        if not found then
          raise exception 'Style reference version conflict' using errcode = '40001';
        end if;
      end if;
    else
      raise exception 'Invalid style reference operation' using errcode = '22023';
    end if;
  end loop;
  if jsonb_array_length(remaining) > 0 then
    perform public.mos_commit_ops(remaining);
  end if;
end;
$$;

revoke all on function public.mos_commit_style_ops(jsonb) from public, anon, authenticated;
grant execute on function public.mos_commit_style_ops(jsonb) to service_role;
notify pgrst, 'reload schema';
