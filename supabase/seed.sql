-- From psql, set a Supabase Auth user's UUID before running this file:
-- SET mos.seed_user_id = '00000000-0000-0000-0000-000000000000';
begin;
do $$
declare owner uuid := nullif(current_setting('mos.seed_user_id', true), '')::uuid;
declare org text := 'org_00000000000000000000000001';
declare biz text := 'biz_00000000000000000000000001';
declare stamp text := to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if owner is null then
    raise notice 'Seed omitido. Define mos.seed_user_id con el UUID de un usuario de Supabase Auth.';
    return;
  end if;
  if exists (select from public.organizations where id = org) then
    raise notice 'El negocio de ejemplo ya existe.';
    return;
  end if;
  insert into public.organizations (id, name) values (org, 'Pizzeria Fuoco Lento');
  insert into public.members (organization_id, user_id, role) values (org, owner, 'owner');
  insert into public.businesses (id, organization_id, data, brand, brand_version, preferences, preferences_version)
  values (
    biz, org, jsonb_build_object('id', biz, 'organizationId', org, 'slug', 'fuoco-lento', 'name',
      'Pizzeria Fuoco Lento', 'isExample', true, 'languages', jsonb_build_object('ui', 'es', 'content', 'it'),
      'version', 1, 'createdAt', stamp, 'updatedAt', stamp),
    jsonb_build_object('businessId', biz, 'version', 1), 1,
    jsonb_build_object('businessId', biz, 'version', 1, 'rules', '[]'::jsonb), 1
  );
  insert into public.calendar (id, business_id, data)
    values (biz, biz, jsonb_build_object('businessId', biz, 'entries', '[]'::jsonb, 'version', 1));
end;
$$;
commit;

