-- Run after the messaging and registration migrations, on a test database.
begin;
set local role service_role;
do $$
declare
  event uuid;
  family_group uuid;
  youth_group uuid;
  signup uuid;
  batch_row uuid;
begin
  insert into invitation.site_events(slug,title,starts_at,registration_closes_at,registration_type)
  values ('group-test','Test',now(),now(),'family') returning id into event;
  insert into invitation.site_event_registrations(event_id,name,party_size,request_id,family_email)
  values (event,'Rodina A',2,gen_random_uuid(),'a@example.test');
  family_group := invitation.create_message_group('Group test',event,null,array['manual@example.test']);
  assert exists (select from invitation.message_group_emails where group_id = family_group and email = 'manual@example.test');
  begin
    perform invitation.create_message_group('Invalid group test',null,null,array['']);
    raise exception 'Expected invalid email to abort group creation';
  exception when check_violation then null;
  end;
  assert not exists (select from invitation.message_groups where name = 'Invalid group test');
  insert into invitation.site_event_registrations(event_id,name,party_size,request_id,family_email)
  values (event,'Rodina B',3,gen_random_uuid(),'b@example.test'),
    (event,'Rodina C',1,gen_random_uuid(),'b@example.test');
  insert into invitation.message_group_emails(group_id,email)
  values (family_group,'a@example.test'),(family_group,'manual@example.test'),(family_group,'manual@example.test')
  on conflict (group_id,email) do nothing;
  assert (select count(*) = 3 from invitation.message_group_members where group_id = family_group);
  assert (select array_agg(email order by email) = array['a@example.test','b@example.test']
    from invitation.message_group_members where group_id = family_group and is_registered);
  -- The imported address remains in the group after its registration is removed.
  delete from invitation.site_event_registrations where event_id = event and family_email = 'a@example.test';
  assert exists (select from invitation.message_group_members where group_id = family_group
    and email = 'a@example.test' and not is_registered);
  assert not exists (select from invitation.contacts where email = 'manual@example.test');

  select public.upsert_party_registration('2099-01-02','Youth test','youth-group@example.test',
    '+421900000000',false,null,'test') into signup;
  insert into invitation.message_groups(name,party_event_id)
  select 'Youth group test',event_id from invitation.party_registrations where id = signup
  returning id into youth_group;
  assert exists (select from invitation.message_group_members where group_id = youth_group
    and email = 'youth-group@example.test' and phone = '+421900000000' and is_registered);
  delete from invitation.party_registrations where id = signup;
  assert not exists (select from invitation.message_group_members where group_id = youth_group);

  insert into invitation.message_queue(group_id,channel,recipient,body,scheduled_for,automation_id)
  values (family_group,'email','manual@example.test','Test',now(),'manual-group-test') returning id into batch_row;
  assert exists (select from invitation.claim_due_messages(1,'manual-group-test')
    where id = batch_row and contact_id is null and group_id = family_group);
end;
$$;
rollback;
