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
  insert into invitation.message_groups(name,site_event_id)
  values ('Group test',event) returning id into family_group;
  insert into invitation.site_event_registrations(event_id,name,party_size,request_id,family_email)
  values (event,'Rodina B',3,gen_random_uuid(),'b@example.test');
  insert into invitation.message_group_emails(group_id,email)
  values (family_group,'a@example.test'),(family_group,'manual@example.test'),(family_group,'manual@example.test')
  on conflict (group_id,email) do nothing;
  assert (select count(*) = 3 from invitation.message_group_members where group_id = family_group);
  assert not exists (select from invitation.contacts where email = 'manual@example.test');

  select public.upsert_party_registration('2099-01-02','Youth test','youth-group@example.test',
    '+421900000000',false,null,'test') into signup;
  insert into invitation.message_groups(name,party_event_id)
  select 'Youth group test',event_id from invitation.party_registrations where id = signup
  returning id into youth_group;
  assert exists (select from invitation.message_group_members where group_id = youth_group
    and email = 'youth-group@example.test' and phone = '+421900000000');
  delete from invitation.party_registrations where id = signup;
  assert not exists (select from invitation.message_group_members where group_id = youth_group);

  insert into invitation.message_queue(group_id,channel,recipient,body,scheduled_for,automation_id)
  values (family_group,'email','manual@example.test','Test',now(),'manual-group-test') returning id into batch_row;
  assert exists (select from invitation.claim_due_messages(1,'manual-group-test')
    where id = batch_row and contact_id is null and group_id = family_group);
end;
$$;
rollback;
