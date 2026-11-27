-- Contacts are invitation recipients. Each named attendee has their own registration.
create function invitation.party_attendee_name(value text)
returns text language sql immutable strict parallel safe
set search_path = pg_catalog
as $$
  select nullif(btrim(regexp_replace(normalize(value), '[[:space:]]+', ' ', 'g')), '');
$$;

create function invitation.party_phone_key(value text)
returns text language sql immutable strict parallel safe
set search_path = pg_catalog
as $$
  select nullif(regexp_replace(regexp_replace(value, '[^0-9]', '', 'g'), '^00', ''), '');
$$;

alter table invitation.party_registrations
  add column attendee_name text collate pg_catalog."und-x-icu",
  add column attendee_email text,
  add column attendee_phone text;

-- Legacy registrations only retained the current contact details. Preserve IDs,
-- registered_at (signed cancellation links), food choices and outbox generations.
update invitation.party_registrations r
set attendee_name = invitation.party_attendee_name(c.name),
    attendee_email = nullif(lower(btrim(c.email)), ''),
    attendee_phone = c.phone
from invitation.contacts c
where c.id = r.contact_id;

alter table invitation.party_registrations
  drop constraint party_registrations_event_id_contact_id_key;

create unique index party_registrations_event_contact_attendee
  on invitation.party_registrations (event_id, contact_id, lower(attendee_name));

create or replace function public.upsert_party_registration(
  p_event_date date, p_name text, p_email text, p_phone text,
  p_wants_food boolean default false, p_message text default null,
  p_source text default 'website'
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, invitation, pg_temp
as $$
declare
  v_name text collate pg_catalog."und-x-icu" := invitation.party_attendee_name(p_name);
  v_email text := nullif(lower(btrim(p_email)), '');
  v_phone text := nullif(btrim(p_phone), '');
  v_phone_key text := invitation.party_phone_key(v_phone);
  v_source text := coalesce(nullif(btrim(p_source), ''), 'website');
  v_event_id uuid;
  v_contact invitation.contacts%rowtype;
  v_registration_id uuid;
begin
  if p_event_date is null or v_name is null or length(v_name) > 120
     or (v_email is null and v_phone_key is null)
     or length(v_email) > 254 or length(v_phone) > 32 then
    raise exception 'Invalid Party registration' using errcode = '22023';
  end if;

  insert into invitation.party_events (event_date, starts_at, registration_deadline, status)
  values (
    p_event_date,
    (p_event_date + time '16:00') at time zone 'Europe/Bratislava',
    ((p_event_date - 2) + time '20:00') at time zone 'Europe/Bratislava',
    'open'
  )
  on conflict (event_date) do update set updated_at = now()
  returning id into v_event_id;

  -- A phone may belong to several contacts. Serialize phone-based contact
  -- creation across events, and prefer the submitted email whenever it exists.
  if v_phone_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('party-phone:' || v_phone_key, 0));
  end if;
  if v_email is not null then
    perform pg_advisory_xact_lock(hashtextextended('party-email:' || v_email, 0));
  end if;

  -- The submitted address on an existing registration remains valid even if
  -- the invitation recipient later changes their email or phone.
  select c.* into v_contact
  from invitation.party_registrations r join invitation.contacts c on c.id = r.contact_id
  where r.event_id = v_event_id and lower(r.attendee_name) = lower(v_name)
    and (r.attendee_email = v_email or (v_email is null and r.attendee_email is null
         and invitation.party_phone_key(r.attendee_phone) = v_phone_key))
  order by r.registered_at, r.id
  limit 1 for update of c;

  if v_contact.id is null and v_email is not null then
    select * into v_contact from invitation.contacts where email = v_email for update;
  end if;
  if v_contact.id is null and v_phone_key is not null then
    select * into v_contact from invitation.contacts c
    where invitation.party_phone_key(c.phone) = v_phone_key
      and (v_email is null or (c.email is null and
        (c.name is null or lower(invitation.party_attendee_name(c.name) collate pg_catalog."und-x-icu") = lower(v_name))))
    order by c.created_at, c.id
    limit 1 for update;
  end if;

  if v_contact.id is null then
    insert into invitation.contacts (name, email, phone, source)
    values (v_name, v_email, v_phone, v_source)
    on conflict (email) where email is not null do update set email = excluded.email
    returning * into v_contact;
  elsif (v_contact.name is null or
         lower(invitation.party_attendee_name(v_contact.name) collate pg_catalog."und-x-icu") = lower(v_name))
    and ((v_email is not null and (v_contact.email is null or v_contact.email = v_email)) or
         (v_email is null and invitation.party_phone_key(v_contact.phone) = v_phone_key)) then
    update invitation.contacts
    set name = v_name, email = coalesce(v_email, email), phone = coalesce(v_phone, phone),
        source = v_source, active = true
    where id = v_contact.id;
  end if;

  insert into invitation.party_registrations as r
    (event_id, contact_id, attendee_name, attendee_email, attendee_phone, wants_food, message, source)
  values (v_event_id, v_contact.id, v_name, v_email, v_phone,
          coalesce(p_wants_food, false), nullif(btrim(p_message), ''), v_source)
  on conflict (event_id, contact_id, lower(attendee_name)) do update
  set attendee_email = excluded.attendee_email, attendee_phone = excluded.attendee_phone,
      wants_food = excluded.wants_food, message = excluded.message,
      source = excluded.source, registered_at = clock_timestamp()
  where (r.attendee_email, r.attendee_phone, r.wants_food, r.message, r.source) is distinct from
        (excluded.attendee_email, excluded.attendee_phone, excluded.wants_food, excluded.message, excluded.source)
  returning id into v_registration_id;

  -- An unchanged retry keeps the cancellation token and Discord generation valid.
  if v_registration_id is null then
    select id into strict v_registration_id from invitation.party_registrations
    where event_id = v_event_id and contact_id = v_contact.id and lower(attendee_name) = lower(v_name);
  end if;
  return v_registration_id;
end;
$$;
