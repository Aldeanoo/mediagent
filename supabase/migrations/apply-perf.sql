-- Performance migrations bundle for Supabase SQL Editor.
-- Apply after migrations 001–011. Safe to run repeatedly.

create index if not exists jobs_website_build_latest
  on public.jobs (business_id, (data->>'createdAt') desc, id desc)
  where data->>'type' = 'build_website';
