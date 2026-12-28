create or replace view invitation.message_group_members with (security_invoker = true) as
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
(select distinct on (group_id, email, phone) group_id, id, name, email, phone, contact_id, true as is_registered
from registrations where email is not null or phone is not null
order by group_id, email, phone, id)
union all
select m.group_id, m.id, null, m.email, null, null, false
from invitation.message_group_emails m
where not exists (select 1 from registrations r where r.group_id = m.group_id and r.email = m.email);
