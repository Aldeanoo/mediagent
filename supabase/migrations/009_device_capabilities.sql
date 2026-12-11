-- Store reported hardware capabilities (GPU/NVENC, FFmpeg, Whisper) on linked devices.
alter table public.devices
  add column if not exists capabilities jsonb;

grant select (capabilities) on public.devices to authenticated;

notify pgrst, 'reload schema';
