create or replace function public.claim_job(
  types text[], worker text, lease_seconds integer, business_ids text[] default null, compute_target text default 'local'
) returns setof public.jobs
language plpgsql set search_path = '' as $$
declare candidate public.jobs%rowtype;
declare stamp timestamptz;
declare stamp_iso text;
declare lease_iso text;
begin
  if lease_seconds not between 30 and 3600 or worker is null then
    raise exception 'Invalid lease' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock_shared(813743292);
  stamp := clock_timestamp();
  stamp_iso := to_char(stamp at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  lease_iso := to_char((stamp + make_interval(secs => lease_seconds)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');

  loop
    select j.* into candidate from public.jobs j
    where j.type = any(types)
      and (business_ids is null or j.business_id = any(business_ids))
      and j.data->>'compute' = compute_target
      and (j.data#>>'{input,deviceId}' is null or j.data#>>'{input,deviceId}' = worker)
      and (j.status = 'queued'
        or (j.status = 'processing' and (j.data->>'leaseUntil')::timestamptz <= stamp)
        or (j.status = 'failed' and j.data#>>'{error,retryable}' = 'true'
          and (j.data->>'attempts')::int < (j.data->>'maxAttempts')::int))
    order by j.updated_at, j.id
    limit 1
    for update skip locked;
    if not found then return; end if;
    if (candidate.data->>'attempts')::int >= (candidate.data->>'maxAttempts')::int then
      update public.jobs as j set version = j.version + 1,
        data = (j.data - array['claimedBy','leaseUntil']) || jsonb_build_object(
          'status','failed','updatedAt',stamp_iso,'finishedAt',stamp_iso,
          'error',jsonb_build_object('code','lease_expired','message','Se agotaron los intentos del trabajo.','retryable',false))
      where j.id = candidate.id;
      continue;
    end if;

    -- Materialize processing/failed -> queued before taking a fresh lease.
    if candidate.status <> 'queued' then
      update public.jobs as j set version = j.version + 1,
        data = (j.data - array['claimedBy','leaseUntil','error','finishedAt','progressLabel'])
          || jsonb_build_object('status','queued','progress',0,'updatedAt',stamp_iso)
      where j.id = candidate.id;
    end if;
    return query
      update public.jobs as j set version = j.version + 1, lease_seconds = claim_job.lease_seconds,
        data = (j.data - array['error','finishedAt','progressLabel']) || jsonb_build_object(
          'status','processing','progress',0,'claimedBy',worker,'leaseUntil',lease_iso,'updatedAt',stamp_iso,
          'attempts',(j.data->>'attempts')::int + 1)
      where j.id = candidate.id returning j.*;
    return;
  end loop;
end;
$$;

revoke all on function public.claim_job(text[], text, integer, text[], text) from public, anon, authenticated;
grant execute on function public.claim_job(text[], text, integer, text[], text) to service_role;
