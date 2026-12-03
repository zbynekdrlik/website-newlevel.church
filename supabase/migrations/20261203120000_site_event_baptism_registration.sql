alter table invitation.site_events
  drop constraint site_events_registration_type_check,
  add check (registration_type in ('individual', 'family', 'baptism'));

-- A binding signup identifies one attendee by request UUID, even if a family shares an email.
alter table invitation.site_event_registrations
  add column attendee_email text check (attendee_email is null or
    (length(attendee_email) between 3 and 254 and attendee_email = lower(trim(attendee_email)))),
  drop constraint site_event_registration_fields,
  add constraint site_event_registration_fields check (
    (email is not null and phone is not null and wants_food is not null
      and party_size is null and contribution is null and request_id is null and attendee_email is null)
    or
    (party_size is not null and request_id is not null
      and email is null and phone is null and wants_food is null and attendee_email is null)
    or
    (request_id is not null and phone is not null and email is null and wants_food is null
      and party_size is null and contribution is null and family_email is null)
  );

create or replace trigger queue_site_event_discord_notification_on_change
after update of name, phone, wants_food, party_size, contribution, family_email, attendee_email
on invitation.site_event_registrations for each row
when (
  (old.name, old.phone, old.wants_food, old.party_size, old.contribution, old.family_email, old.attendee_email)
  is distinct from
  (new.name, new.phone, new.wants_food, new.party_size, new.contribution, new.family_email, new.attendee_email)
)
execute function invitation.queue_site_event_discord_notification();

insert into invitation.site_events (slug, title, registration_type, starts_at, registration_closes_at)
values (
  'krsty-na-youth', 'Krsty na Youth', 'baptism',
  timestamp '2026-12-04 18:30' at time zone 'Europe/Bratislava',
  timestamp '2026-12-04 18:30' at time zone 'Europe/Bratislava'
);
