create table invitation.message_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  site_event_id uuid references invitation.site_events(id) on delete set null,
  party_event_id uuid references invitation.party_events(id) on delete set null,
  check (num_nonnulls(site_event_id, party_event_id) <= 1)
);
create unique index message_groups_name on invitation.message_groups (lower(btrim(name)));

create table invitation.message_group_emails (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references invitation.message_groups(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
  unique (group_id, email)
);

-- Registrations stay authoritative, including corrections and Youth cancellations.
create view invitation.message_group_members with (security_invoker = true) as
with registrations as not materialized (
  select g.id as group_id, r.id, r.name, coalesce(r.email, r.family_email, r.attendee_email) as email,
         r.phone, null::uuid as contact_id
  from invitation.message_groups g
  join invitation.site_event_registrations r on r.event_id = g.site_event_id
  union all
  select g.id, r.id, r.attendee_name, r.attendee_email, r.attendee_phone, r.contact_id
  from invitation.message_groups g
  join invitation.party_registrations r on r.event_id = g.party_event_id
)
(select distinct on (group_id, email, phone) group_id, id, name, email, phone, contact_id
from registrations where email is not null or phone is not null
order by group_id, email, phone, id)
union all
select m.group_id, m.id, null, m.email, null, null
from invitation.message_group_emails m
where not exists (select 1 from registrations r where r.group_id = m.group_id and r.email = m.email);

-- Group-only destinations must not become recipients of general Youth campaigns.
alter table invitation.message_queue
  add column group_id uuid references invitation.message_groups(id),
  alter column contact_id drop not null,
  add constraint message_queue_recipient_source check (contact_id is not null or group_id is not null);

alter table invitation.message_groups enable row level security;
alter table invitation.message_group_emails enable row level security;
revoke all on invitation.message_groups, invitation.message_group_emails, invitation.message_group_members
  from public, anon, authenticated;
grant select, insert on invitation.message_groups, invitation.message_group_emails to service_role;
grant select on invitation.message_group_members to service_role;
