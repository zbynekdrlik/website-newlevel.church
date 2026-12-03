-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database.
begin;
set local role service_role;
do $$
declare
  family_event uuid := gen_random_uuid();
  other_event uuid := gen_random_uuid();
  baptism_event uuid := gen_random_uuid();
  first_request uuid := gen_random_uuid();
begin
  insert into invitation.site_events (id, slug, title, starts_at, registration_closes_at, registration_type)
  values (family_event, family_event::text, 'Family test', now(), now(), 'family'),
         (other_event, other_event::text, 'Individual test', now(), now(), 'individual'),
         (baptism_event, baptism_event::text, 'Baptism test', now(), now(), 'baptism');

  insert into invitation.site_event_registrations (event_id, request_id, name, family_email, party_size)
  values (family_event, first_request, 'Rodina', 'family@example.test', 3),
         (family_event, gen_random_uuid(), 'Rodina', 'family@example.test', 4);
  insert into invitation.site_event_registrations (event_id, name, email, phone, wants_food)
  values (other_event, 'Hosť', 'guest@example.test', '0900123456', false);

  insert into invitation.site_event_registrations (event_id, request_id, name, phone, attendee_email)
  values (baptism_event, first_request, 'Hosť A', '0900123456', null),
         (baptism_event, gen_random_uuid(), 'Hosť B', '0900123456', 'shared@example.test'),
         (baptism_event, gen_random_uuid(), 'Hosť C', '0900123456', 'shared@example.test');
  insert into invitation.site_event_registrations (event_id, request_id, name, phone)
  values (baptism_event, first_request, 'Hosť A', '0900123456')
  on conflict (event_id, request_id) do update set phone = excluded.phone;
  if not exists (select 1 from invitation.site_event_registration_totals(baptism_event)
                 where registrations = 3 and attendees = 3) then
    raise exception 'Binding signups must count each attendee once, including retries and shared contacts';
  end if;
  begin
    insert into invitation.site_event_registrations (event_id, request_id, name)
    values (baptism_event, gen_random_uuid(), 'Bez telefónu');
    raise exception 'A baptism signup without a phone was accepted';
  exception when check_violation then null;
  end;

  if not exists (select 1 from invitation.site_event_registration_totals(family_event)
                 where registrations = 2 and attendees = 7)
     or not exists (select 1 from invitation.site_event_registration_totals(other_event)
                    where registrations = 1 and attendees = 1) then
    raise exception 'Totals must count all people at the selected event only';
  end if;

  update invitation.site_event_registrations set family_email = 'updated@example.test'
    where event_id = family_event and request_id = first_request;
  if not exists (
    select 1 from invitation.site_event_registrations r
    join invitation.site_event_discord_notifications n on n.registration_id = r.id
    where r.event_id = family_event and r.request_id = first_request and n.generation = 2
  ) then raise exception 'Changing only the contact email must requeue the notification'; end if;
end;
$$;
rollback;
