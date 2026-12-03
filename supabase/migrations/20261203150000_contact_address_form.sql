alter table invitation.contacts
  add column address_form text check (address_form in ('masculine', 'feminine'));
