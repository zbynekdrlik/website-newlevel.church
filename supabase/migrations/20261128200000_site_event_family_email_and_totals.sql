-- A family uses a request UUID for retries. Its contact address can be shared.
alter table invitation.site_event_registrations
  add column family_email text check (
    family_email is null or (
      party_size is not null and length(family_email) between 3 and 254
      and family_email = lower(trim(family_email))
    )
  );

create or replace trigger queue_site_event_discord_notification_on_change
after update of name, phone, wants_food, party_size, contribution, family_email
on invitation.site_event_registrations for each row
when (
  (old.name, old.phone, old.wants_food, old.party_size, old.contribution, old.family_email)
  is distinct from
  (new.name, new.phone, new.wants_food, new.party_size, new.contribution, new.family_email)
)
execute function invitation.queue_site_event_discord_notification();

create function invitation.site_event_registration_totals(p_event_id uuid)
returns table (registrations bigint, attendees bigint)
language sql stable security invoker
set search_path = ''
as $$
  select count(*), coalesce(sum(coalesce(r.party_size, 1)), 0)
  from invitation.site_event_registrations r
  where r.event_id = p_event_id;
$$;

revoke all on function invitation.site_event_registration_totals(uuid) from public, anon, authenticated;
grant execute on function invitation.site_event_registration_totals(uuid) to service_role;

alter table invitation.site_event_discord_notifications
  add column discord_thread_id text,
  add column discord_message_id text;
