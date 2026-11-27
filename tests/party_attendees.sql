-- psql -X -v ON_ERROR_STOP=1 -f tests/party_attendees.sql against a migrated local database.
begin;
set local role service_role;
do $$
declare
  friday date := date '2099-03-06';
  mailbox text := gen_random_uuid()::text || '@example.test';
  host_id uuid;
  guest_id uuid;
  phone_guest uuid;
  original_time timestamptz;
begin
  host_id := public.upsert_party_registration(friday, 'Šimon  Novák', upper(mailbox), '+421 900 000 101', true);
  guest_id := public.upsert_party_registration(friday, 'Lea Nová', mailbox, '+421 900 000 102', true, 'guest');
  if host_id = guest_id or public.get_party_registration_count(friday) <> 2
     or public.get_party_food_registration_count(friday) <> 2 then
    raise exception 'Shared mailbox should register two people and two portions';
  end if;

  select registered_at into strict original_time from invitation.party_registrations where id = host_id;
  if public.upsert_party_registration(friday, normalize(' šIMON Novák ', NFD), mailbox, '+421 900 000 101', true) <> host_id
     or (select registered_at from invitation.party_registrations where id = host_id) <> original_time
     or (select generation from invitation.party_discord_notifications where registration_id = host_id) <> 1 then
    raise exception 'Retry must keep the same registration, cancellation version and notification';
  end if;
  if not exists (
    select 1 from invitation.party_registrations r join invitation.contacts c on r.contact_id = c.id
    where r.id = guest_id and r.attendee_name = 'Lea Nová' and r.attendee_phone = '+421 900 000 102'
      and r.attendee_email = mailbox and c.phone = '+421 900 000 101' and lower(c.name) = 'šimon novák'
  ) then raise exception 'Guest details must be independent of the contact profile'; end if;

  perform public.upsert_party_registration(friday, 'Šimon Novák', mailbox, '+421 900 000 101', false);
  if public.get_party_food_registration_count(friday) <> 1 or public.get_party_registration_count(friday) <> 2
     or not exists (select 1 from invitation.party_registrations where id = guest_id and wants_food and message = 'guest')
     or (select generation from invitation.party_discord_notifications where registration_id = host_id) <> 2 then
    raise exception 'Changing one meal must only affect its attendee';
  end if;
  delete from invitation.party_registrations where id = host_id and registered_at = original_time;
  if found then raise exception 'A stale cancellation link removed an updated registration'; end if;

  delete from invitation.party_registrations where id = guest_id;
  if public.get_party_registration_count(friday) <> 1 or public.get_party_food_registration_count(friday) <> 0
     or not exists (select 1 from invitation.party_registrations where id = host_id) then
    raise exception 'Cancelling the guest should preserve the host';
  end if;

  perform public.upsert_party_registration(friday, 'Adam', 'adam-' || mailbox, '+421 900 000 101', true);
  perform public.upsert_party_registration(friday, 'Martin', null, '+421 900 000 103', true);
  phone_guest := public.upsert_party_registration(friday, 'Peter', null, '00421 900 000 103', false);
  if public.upsert_party_registration(friday, 'Peter', null, '00421 900 000 103', false) <> phone_guest
     or public.get_party_registration_count(friday) <> 4 or public.get_party_food_registration_count(friday) <> 2 then
    raise exception 'Shared phone and phone-only signups must count each person once';
  end if;
  update invitation.contacts set phone = '+421 900 000 104'
  where id = (select contact_id from invitation.party_registrations where id = phone_guest);
  if public.upsert_party_registration(friday, 'Peter', null, '00421 900 000 103', false) <> phone_guest then
    raise exception 'Changing the contact phone must not duplicate an existing guest';
  end if;

  perform public.upsert_party_registration(friday + 7, 'Šimon Novák', mailbox, null, true);
  if public.get_party_registration_count(friday + 7) <> 1 or public.get_party_registration_count(friday) <> 4 then
    raise exception 'Each event needs its own attendance count';
  end if;
end;
$$;
rollback;
