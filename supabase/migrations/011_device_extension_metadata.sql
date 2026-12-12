-- Store device kind (worker vs browser extension), pairing timestamp, and structured client metadata
-- (browser, OS, extension version, last read/ingest timestamps, worker source folders).
alter table public.devices
  add column if not exists kind text,
  add column if not exists paired_at timestamptz,
  add column if not exists metadata jsonb;

update public.devices
set kind = case when name = 'Extensión de Marketing OS' then 'extension' else 'worker' end
where kind is null;

update public.devices
set kind = 'extension'
where kind = 'worker' and name = 'Extensión de Marketing OS';

update public.devices
set paired_at = coalesce(paired_at, updated_at, clock_timestamp())
where paired_at is null;

alter table public.devices
  alter column kind set default 'worker',
  alter column kind set not null,
  alter column paired_at set default clock_timestamp(),
  alter column paired_at set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'devices_kind_check'
      and conrelid = 'public.devices'::regclass
  ) then
    alter table public.devices
      add constraint devices_kind_check check (kind in ('worker', 'extension'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'devices_metadata_object_check'
      and conrelid = 'public.devices'::regclass
  ) then
    alter table public.devices
      add constraint devices_metadata_object_check check (metadata is null or jsonb_typeof(metadata) = 'object');
  end if;
end;
$$;

create index if not exists devices_business_kind_active_idx
  on public.devices (business_id, kind, last_seen_at desc)
  where revoked_at is null;

-- Preserve column-level least privilege for authenticated (token_hash remains hidden).
grant select (kind, paired_at, metadata) on public.devices to authenticated;

notify pgrst, 'reload schema';
