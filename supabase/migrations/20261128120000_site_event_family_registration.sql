alter table invitation.site_events
  add column registration_type text not null default 'individual'
    check (registration_type in ('individual', 'family'));

alter table invitation.site_event_registrations
  alter column email drop not null,
  alter column phone drop not null,
  alter column wants_food drop not null,
  add column party_size integer check (party_size > 0),
  add column contribution text check (length(contribution) between 1 and 500),
  add column request_id uuid,
  add unique (event_id, request_id),
  add constraint site_event_registration_fields check (
    (email is not null and phone is not null and wants_food is not null
      and party_size is null and contribution is null and request_id is null)
    or
    (party_size is not null and request_id is not null
      and email is null and phone is null and wants_food is null)
  );

drop trigger queue_site_event_discord_notification_on_change on invitation.site_event_registrations;
create trigger queue_site_event_discord_notification_on_change
after update of name, phone, wants_food, party_size, contribution on invitation.site_event_registrations
for each row
when (
  (old.name, old.phone, old.wants_food, old.party_size, old.contribution)
  is distinct from
  (new.name, new.phone, new.wants_food, new.party_size, new.contribution)
)
execute function invitation.queue_site_event_discord_notification();

insert into invitation.site_events (slug, title, starts_at, registration_closes_at, registration_type)
values (
  'silvestrovsky-vecer-2026-12-31',
  'Silvestrovský večer v New Level Church',
  timestamp '2026-12-31 18:00' at time zone 'Europe/Bratislava',
  timestamp '2026-12-31 18:00' at time zone 'Europe/Bratislava',
  'family'
);
