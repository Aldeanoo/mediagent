-- From psql, set a Supabase Auth user's UUID before running this file:
-- SET mos.seed_user_id = '00000000-0000-0000-0000-000000000000';
begin;
do $$
declare owner uuid := nullif(current_setting('mos.seed_user_id', true), '')::uuid;
declare org text := 'org_00000000000000000000000001';
declare biz text := 'biz_01M9HQREN1GJXM6N4VYRP7N9XB';
declare campaign text := 'cmp_00000000000000000000000001';
declare reel text := 'cnt_00000000000000000000000001';
declare photo text := 'cnt_00000000000000000000000002';
declare revision text := 'rev_00000000000000000000000001';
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
    jsonb_build_object('businessId', biz, 'version', 1, 'tone', 'Cercano y artesanal',
      'colors', jsonb_build_array('#AF3029', '#1E2924')), 1,
    jsonb_build_object('businessId', biz, 'version', 1, 'rules', jsonb_build_array(jsonb_build_object(
      'id', 'rul_00000000000000000000000001', 'text', 'Conservar el sonido ambiente de la cocina.',
      'scope', 'video', 'source', jsonb_build_object('kind', 'onboarding'), 'createdAt', stamp))), 1
  );
  -- Editorial proposals only. The sample never invents media, renders, or published posts.
  insert into public.campaigns (id, business_id, data)
  values (campaign, biz, jsonb_build_object('id', campaign, 'businessId', biz,
    'title', 'Dal forno alla tavola', 'objective', 'Presentare il lavoro di cucina',
    'contentIds', jsonb_build_array(reel, photo), 'createdAt', stamp, 'updatedAt', stamp));
  insert into public.contents (id, business_id, data)
  values
    (reel, biz, jsonb_build_object('id', reel, 'businessId', biz, 'campaignId', campaign, 'kind', 'reel',
      'title', 'Dal forno alla tavola', 'currentRevisionId', revision, 'createdAt', stamp, 'updatedAt', stamp)),
    (photo, biz, jsonb_build_object('id', photo, 'businessId', biz, 'campaignId', campaign, 'kind', 'photo',
      'title', 'La margherita', 'createdAt', stamp, 'updatedAt', stamp));
  insert into public.revisions (id, business_id, data)
  values (revision, biz, jsonb_build_object('id', revision, 'contentId', reel, 'number', 1, 'createdAt', stamp));
  insert into public.calendar (id, business_id, data)
    values (biz, biz, jsonb_build_object('businessId', biz, 'version', 1, 'entries', jsonb_build_array(jsonb_build_object(
      'date', stamp, 'contentId', reel, 'platform', 'instagram', 'format', 'reel', 'status', 'proposed'))));
end;
$$;
commit;
