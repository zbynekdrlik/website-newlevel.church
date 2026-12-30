# New Level Church website

## Website handover

- The maintainer edits the site by giving Codex or Claude instructions in the repository. Follow this workflow in handover material. The Slovak volunteer guide is in `docs/manual-spravcu-webu.md`.

## Product and stack

- Static Astro 5 site deployed to Cloudflare Pages as `newlevel-church`.
  Pushing `main` runs `.github/workflows/deploy.yml` with the project's
  Cloudflare account secrets. Direct `./deploy.sh` requires credentials for
  that same account.
- Supabase project `kbpuhcuiljbwgxgiauku` provides the `invitation` schema and
  Deno Edge Functions.
- The separate Buffet app keeps its database migration in this project's
  `supabase/migrations/20261015120000_buffet_initial.sql` and catalog extension
  `supabase/migrations/20261015130000_buffet_catalog.sql`. One-time member links
  are in `supabase/migrations/20261016133000_buffet_member_invitations.sql` and
  `supabase/functions/buffet-member-invite/index.ts`. Its `buffet` schema
  is private; authenticated clients use `public.buffet_*` invoker wrappers.
  Do not expose `buffet` through the Data API or grant direct table access. The
  invitation Edge Function is the only component that creates seller Auth
  users; raw invite tokens and generated passwords must never be persisted.
  Its authenticated PWA handoff action generates a one-time magic-link hash for
  the same active invitation account after checking JWT and membership. Deploy
  this function before the Bufet frontend; do not expose service credentials or
  copy refresh tokens into the PWA.
  Auth passwords must fit the 72-byte limit; run
  `deno test supabase/functions/buffet-member-invite/credentials_test.ts` when
  changing invitation credentials. Production invitation checks must exercise
  successful redemption and session access, not only invalid-token responses.
  Member permissions live in `20261016150000_buffet_member_permissions.sql`:
  sales/reversals, meetings/cash, restocking, and products/categories/photos are
  independent boolean grants. Only active admins set these grants; admin access
  is implicit. RPCs and photo Storage RLS must enforce current grants and active
  membership. Existing/new sellers retain sales/meetings access by default.
  `20261022180000_buffet_member_invite_permission.sql` adds the independent
  `can_invite_members` grant. It allows active sellers to create one-time links
  without access to member lists, deactivation, or permission editing; only
  admins assign the grant. Apply it before deploying the matching Bufet UI.
  Optional inventory tracking is in `20261019160000_buffet_optional_stock.sql`:
  `products.track_stock` defaults true and `sales.stock_tracked` snapshots whether
  inventory was consumed. Reversal must use the sale's snapshot even after a
  product mode change. The nine-argument product-details RPC requires an explicit
  tracking boolean; the legacy eight-argument RPC preserves existing modes.
  `20261019173000_buffet_cancel_meeting.sql` adds open-meeting cancellation for
  active admins only. It uses the meeting lock, restores unreversed sales'
  consumed stock from `stock_tracked`, preserves restocks/audit rows, and records
  `cancelled_at`/`cancelled_by` with terminal `closed_at`. Retries are no-ops;
  closed meetings remain immutable. All reports must exclude cancelled meetings.
  `20261022120000_buffet_stock_adjustments.sql` adds audited signed stock changes
  through `public.buffet_adjust_stock` with the existing `can_restock` grant,
  product row locks, nonnegative stock and UUID replay safety. Legacy restocks
  remain positive-only. Apply it before deploying the matching Bufet stock UI.
  Regression tests live in the Bufet sibling's `tests/test_database.sh`.
  `20261025120000_buffet_purchases.sql` groups sale lines under a purchase UUID;
  its new record/reversal RPCs keep all lines atomic, check the displayed total,
  and preserve safe retries. Apply this reviewed migration before the Bufet cart UI.
  `20261112130000_buffet_snapshot_performance.sql` pages the frequently
  refreshed Bufet snapshot by 30 complete purchase groups; member-only
  `public.buffet_sales_page` fetches older groups with a keyset cursor. Apply it
  only after the compatible Bufet frontend is live.
  `20261113130000_buffet_unpaid_orders.sql` adds named unpaid purchases. Stock is
  consumed when the order is issued, while payment is counted only on the open
  meeting where the debt is settled. The private order table and member-only RPCs
  keep customer names out of direct Data API access. Review and apply the migration
  separately before using the feature in the Bufet frontend.
  Hosted Storage allows updating policy conditions, but renaming a policy on
  `storage.objects` fails with an owner error for the CLI migration role; retain
  the existing policy names when changing their conditions.
- The messaging admin is `src/pages/admin/sms.astro`; its API is
  `supabase/functions/admin-sms/index.ts`.
- The Youth page `src/pages/youth/index.astro` loads
  `src/content/party/photos/*.json` for its gallery and rotating hero. Every
  photo path must exist under `public/`; activity photos are selected by
  `activityPhotosByTitle` in the page.
- Homepage hero photos in `src/content/homepage/hero.json` fill the viewport;
  use large originals, not the 600×400 gallery thumbnails in `public/images/uploads/`.
- The homepage upcoming-events section reads dated events from
  `src/content/homepage/upcoming-events.json`. Poster images live under
  `public/images/events/`. Omit `registrationUrl` for announcements shown
  directly in the list without a form or poster link. The optional `url`
  points to the venue's map/contact page. Set `showOnHomepage` to false to
  remove an event from the homepage while keeping its shared registration link.
  The browser hides past events using the
  `Europe/Bratislava` calendar date so a static deployment does not go stale.
- The Chlapský večer share link is `/akcie/chlapsky-vecer/#prihlaska`.
  Its form calls Cloudflare `functions/api/register-event.js`, which forwards
  to `register-site-event`. The private `invitation.site_event_registrations`
  table and Discord outbox are created by
  `20261117120000_site_event_registrations.sql`; the Edge Function sends an
  immediate notification and `dispatch-message-cron` retries failures using
  the same `DISCORD_PARTY_WEBHOOK_URL` as Youth. Discord shows the total number
  of registration rows for that event, including people who declined food;
  repeated submissions with the same email update one row. Apply the migration
  before deploying both Edge Functions and then the website. The event's
  registration deadline is 18 November 2026 at 20:00 Bratislava time, set by
  `20261117190000_site_event_registration_deadline.sql` and mirrored in the
  homepage event data for the form's closed state.
- Family event forms share `src/layouts/EventRegistrationPage.astro` and
  `register-site-event`. The server selects the form type from the event row.
  A family submission stores its name, required contact email, headcount and
  optional contribution. The email can be shared by multiple families.
  Retries use the same request UUID; families with the same surname stay
  separate. Poster fields are optional on both the homepage and detail page.
  Discord shows the number of family registrations and the sum of their
  headcounts for that event. The dispatcher uses the Youth webhook with
  `wait=true` and records Discord's message ID and verified target thread in the
  private outbox. Apply `20261128120000_site_event_family_registration.sql` and
  `20261128200000_site_event_family_email_and_totals.sql` before deploying
  `register-site-event`, `dispatch-message-cron` and the website.
- Baptism signups use the same event form and Discord outbox. They require a
  name and phone and store the optional email in `attendee_email`; a request
  UUID makes retries safe and lets attendees share contact details. Leave
  `wants_food` null for baptisms. Apply
  `20261203120000_site_event_baptism_registration.sql` before deploying
  `register-site-event`, `dispatch-message-cron` and the website.

## Messaging architecture

- `python3 configure_email_dns.py` previews Resend DNS changes for
  `newlevel.church`. Add `--forge` to enter the CNAME from Resend and `--apply`
  to create missing records. The script reads `CFAT` from the environment or
  project `.env`. It preserves existing DMARC policies. With DNS-only tokens,
  pass `--zone-id` and copy the Zone ID from the domain overview. The script
  verifies the apex DNS record before writing.
- Outbound SMS, WhatsApp, and email rows are stored in
  `invitation.message_queue`.
- Manual and test emails support 5,000 UTF-16 code units. The shared body
  limits in `_shared/message_body.ts` also drive the editor. Reject oversized
  text before queuing, including after filling in recipient details.
- SMS admin groups combine private manual email imports with current registrations
  for one optional site event or Youth date. The `message_group_members` view
  reads submitted addresses (including family and baptism fields). Group-only
  addresses stay out of the Youth contact pool. Manual group sends use a group ID
  on the queue row and recheck channel eligibility. Apply
  `20261213120000_message_groups.sql` before deploying `admin-sms`,
  `dispatch-message-cron`, `dispatch-message-queue` and the admin page.
  Initial email imports use the atomic `create_message_group` RPC. Apply
  `20261213160000_create_message_group.sql` before updating `admin-sms` and the page.
  The registered-email selection uses `message_group_members.is_registered`
  from the linked event. An address present in both registrations and imports
  counts as registered. Apply `20261228120000_message_group_registration_source.sql`
  before deploying `admin-sms` and then the admin page.
- For groups linked to a site event, `admin-sms` matches the database event slug
  to the homepage catalog's `registrationUrl`. The email queue snapshots the event
  title and URL for scheduled delivery. Redeploy `admin-sms` when changing those
  catalog links. Youth recipients keep the Youth registration link.
- Free-text invitations use `invitation.contacts.address_form`, set per recipient
  in the messaging admin. The shared renderer resolves Slovak `ý/á` endings.
  An unset form keeps the authored wording, except `nie si pokrstený/á`, which
  becomes `nemáš za sebou krst`. Apply `20261203150000_contact_address_form.sql`
  before deploying `admin-sms`, `dispatch-message-cron`, `dispatch-message-queue`,
  `dispatch-messages` and `queue-party-invitations`. The push-to-main workflow
  deploys only the website. An `Unknown action` response when saving the form
  means the target `admin-sms` deployment lacks `set_address_form`.
- Email campaign photos are normalized to JPEG and stored privately in the
  `email-campaign-images` Storage bucket. Email queue rows reference the image
  at `template_parameters.emailImagePath`; the shared dispatcher embeds a
  seven-day signed photo link on `www.newlevel.church/email-images/campaign/`.
  Deploy the Cloudflare Pages photo route before deploying `admin-sms`,
  `dispatch-message-cron` and `dispatch-message-queue`. The route streams the
  JPEG from the private bucket using only the link's Storage token, checks
  expiry before fetching and sends `Cache-Control: private, no-store`.
  WhatsApp image headers continue to use one-hour signed URLs. The optional `Potvrdiť účasť` button is controlled
  by the admin and stored in `template_parameters.emailCtaEnabled`; legacy rows
  keep the button enabled. An optional HTTP(S) override in
  `template_parameters.emailCtaUrl` changes only the button destination.
  The message body still resolves `{{registration_url}}` for its event.
  Deploy `dispatch-message-cron`, `dispatch-message-queue` and then `admin-sms`
  before releasing editor changes that add email button options. Older functions
  silently ignore the custom URL and use the default registration link.
- Shared provider dispatch lives in
  `supabase/functions/_shared/message_queue.ts` and is imported by the admin,
  cron, and authenticated queue dispatcher functions.
- Dispatchers must claim due rows through `invitation.claim_due_messages`;
  never send rows selected directly from `queued`, because manual and cron
  dispatch can overlap. Queued Resend emails use the queue ID as their provider
  idempotency key.
- Multiple contacts may normalize to the same phone number. Manual queue rows
  are deduplicated by channel and recipient, and the database trigger populates
  `recipient_dedupe_key` so one automation cannot send repeatedly to the same
  destination through different contact IDs.
- Campaign WhatsApp messages must use an approved Meta template. The default is
  `youth_invitation` with language `sk`; body parameter 1 is the contact's
  first name. Both `youth_invitation` and `youth_invitation_sk` add `o 18:00`
  after body parameter 2, so the dispatcher must send only the day (`zajtra`
  when sent the day before the event, otherwise the localized date), even when
  a saved or queued `whatsappTemplateIncludesTime` flag is false. Templates
  without a fixed time, such as `youth_out`, require the full date and time in
  parameter 2, even if a saved flag is true. The dispatcher formats relative
  wording at actual send time. If Meta reports that a template expects exactly
  one body parameter, dispatch retries with the first name only.
- Campaign photos are stored in the private `email-campaign-images` bucket. If
  a WhatsApp template reports that its header expects an image, dispatch signs
  that stored photo URL and retries with an image header component.
- `{{event_date}}` inserts the selected event's localized weekday, date without
  a year, and time (for example `v piatok 18. septembra o 18:00`). Static
  wording such as `zajtra` or `tento piatok` is allowed in message text and is
  not automatically warned about or rejected; use the variable when the date
  should follow the selected event.
- Supabase returns `starts_at` timestamps normalized to UTC. Always format their
  time with the `Europe/Bratislava` time zone; never extract the raw ISO hour.
  When creating `party_events`, use `partyEventLocalTimestamp` so the stored
  offset follows daylight saving time on the event date; a fixed `+02:00`
  makes winter invitations one hour early.
- The currently used `youth_out` Meta template has the timing line `📅 {{2}}`
  with no static time. Parameter 2 must contain the complete localized event
  timing from `formatEventDate`, such as `v piatok 2. októbra o 18:00`.
- The `📅` glyph has a platform-specific date baked into its artwork (often
  `17 JUL` or `24 FEB`); it does not reflect the event date. Changing it requires
  a new or edited approved Meta template, preferably using `🕕` instead.
- WhatsApp free text is only appropriate inside the 24-hour customer-service
  window.
- Provider credentials and the service-role key belong only in Supabase secrets,
  never browser code.
- Party registrations are handled by `register-party`; it sends Discord
  notifications with the `DISCORD_PARTY_WEBHOOK_URL` Supabase secret. The
  registration trigger queues each alert in `invitation.party_discord_notifications`;
  `register-party` sends immediately and `dispatch-message-cron` retries failures.
  Do not reintroduce n8n into this path.
- A Party registration belongs to one normalized attendee name per event and
  contact. Names, emails and phones for Discord are snapshots on the registration.
  Matching retries keep the row and outbox generation. The shared contact remains
  the invitation recipient. Apply `20261127120000_party_attendees.sql` before
  deploying `register-party`, `dispatch-message-cron` and the Youth page.
- Youth cancellation requests use the submitted email and send a named, one-hour
  signed link per attendee for the event. Confirmation deletes only the unchanged
  registration. The Cloudflare proxy is `functions/api/cancel-registration.js`.
  Keep tokens in the URL fragment and the signing key on the server.
- The Youth food counter displays confirmed Supabase registration counts only.
  The `/api/counter` legacy KV fallback counts distinct emails and cannot
  represent multiple attendees sharing an address.
- Discord registration notifications show the total registrations for that
  event date, including people who did not request food. Count registration
  rows, not the food counter.
- Before enabling or repairing the cron, inspect overdue queued rows: all due
  rows can be delivered immediately once the cron becomes healthy.

## WhatsApp delivery receipts

- The WhatsApp queue status sent means Meta accepted the API request; it does
  not confirm recipient delivery. The whatsapp-webhook Edge Function verifies
  Meta's signature and stores the latest sent, delivered, read, or failed
  receipt on the queue row. Set WHATSAPP_APP_SECRET and
  WHATSAPP_WEBHOOK_VERIFY_TOKEN in Supabase and subscribe the Meta WABA to the
  messages webhook field. Setup steps are in docs/whatsapp-delivery-webhook.md.

## Staff dishwasher roster

- The private roster UI is `src/pages/staff/riad.astro`; all roster data and
  mutations go through `supabase/functions/dishwasher-roster/index.ts` using the
  `DISHWASHER_STAFF_KEY` secret. The static page must never receive the
  service-role key.
- Production serves both `newlevel.church` and `www.newlevel.church`. Include
  both HTTPS origins in the Supabase `ALLOWED_ORIGINS` secret so browser requests
  to the staff roster and other Edge Functions pass origin validation.
- Roster tables use the `invitation.dishwasher_*` prefix. Only `pending` and
  `confirmed` assignments occupy a shift position; declined/replaced rows are
  retained as history.
- Automatic assignment fills Thursday and Sunday with one active, available
  person, prioritizing the lowest one-year assignment count and then the oldest
  last assignment.
- Members can be added individually or imported from a CSV with `meno`/`name`,
  `email`, and optional `discord_id` columns. Imports update an existing member
  when the normalized email matches.
- `dishwasher_members.also_buffet` is a member-level flag. Discord schedules
  and reminders label assigned people with that flag as `riady + bufet`.
- Discord confirmations use an application bot and signed component
  interactions, not webhook reactions. They require
  `DISCORD_DISHWASHER_BOT_TOKEN`, `DISCORD_DISHWASHER_PUBLIC_KEY`, and
  `DISCORD_DISHWASHER_CHANNEL_ID`. A member's Discord user ID must match the
  account clicking their confirmation button.
- One-way notifications can instead target only a Discord thread using
  `DISCORD_DISHWASHER_WEBHOOK_URL` plus `DISCORD_DISHWASHER_THREAD_ID`; webhook
  mode intentionally omits confirmation buttons.
- Members confirm or decline through signed personal links at `/riad`; links use
  `DISHWASHER_MEMBER_LINK_SECRET`, and the public endpoint returns
  names/statuses only. Declining fills the vacated position and replaces the
  latest relevant Discord webhook messages.
- The database calls `/dishwasher-roster/cron` hourly; at 09:00
  Europe/Bratislava it posts the full schedule on day 1 and a reminder for the
  assigned person one day before each shift.
  `invitation.dishwasher_notification_runs` prevents duplicate posts.
- Deployment and Discord application setup are documented in
  `docs/dishwasher-roster.md`.

## Commands

```bash
npm run dev
npm run build
deno fmt --check supabase/functions
deno check supabase/functions/admin-sms/index.ts
supabase db push --linked
./deploy.sh
```

Deploy only changed Edge Functions. Functions that validate their own admin or
cron header are deployed with `--no-verify-jwt`.
