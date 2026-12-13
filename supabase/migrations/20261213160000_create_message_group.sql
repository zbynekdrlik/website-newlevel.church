-- Save the group and its optional initial import in the same transaction.
create function invitation.create_message_group(
  p_name text, p_site_event_id uuid, p_party_event_id uuid, p_emails text[]
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  new_id uuid;
begin
  insert into invitation.message_groups (name, site_event_id, party_event_id)
  values (p_name, p_site_event_id, p_party_event_id)
  returning id into new_id;

  insert into invitation.message_group_emails (group_id, email)
  select new_id, email from unnest(p_emails) as e(email);

  return new_id;
end;
$$;

revoke all on function invitation.create_message_group(text,uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function invitation.create_message_group(text,uuid,uuid,text[]) to service_role;
