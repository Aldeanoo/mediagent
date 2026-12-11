alter table public.jobs add column lease_seconds integer not null default 300 check (lease_seconds between 30 and 3600);

-- Retain the requested duration on the same row, in the same claiming transaction.
create function public.mos_set_lease_duration() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data->>'status' = 'processing' and old.data->>'status' = 'queued' then
    new.lease_seconds := greatest(30, least(3600, round(extract(epoch from
      (new.data->>'leaseUntil')::timestamptz - (new.data->>'updatedAt')::timestamptz
    ))::integer));
  end if;
  return new;
end;
$$;
create trigger set_lease_duration before update on public.jobs
  for each row execute function public.mos_set_lease_duration();

