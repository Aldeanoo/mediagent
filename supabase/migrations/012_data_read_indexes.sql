-- Keep website-build lookups scoped to one business and ordered without sorting
-- every job row. The existing jobs(business_id, updated_at) index remains useful
-- for queue and sync access patterns.
create index if not exists jobs_website_build_latest
  on public.jobs (business_id, (data->>'createdAt') desc, id desc)
  where data->>'type' = 'build_website';
