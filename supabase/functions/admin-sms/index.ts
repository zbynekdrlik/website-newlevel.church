import {
  corsHeaders,
  createAdminClient,
  json,
  readJsonBody,
  readServiceKey,
  validateRequestBasics,
} from "../_shared/contact.ts";
import {
  getInfobipSmsLogs,
  normalizeE164,
  normalizeSmsSender,
  sendInfobipSms,
  smsRecipientEligibility,
  smsSegmentInfo,
  smsTestModeConfig,
} from "../_shared/infobip.ts";
import {
  MAX_EMAIL_BODY_LENGTH,
  MAX_SHORT_MESSAGE_LENGTH,
  messageBodyLimit,
  normalizeMessageText,
} from "../_shared/message_body.ts";
import {
  dedupeMessageRecipients,
  dispatchDueMessages,
} from "../_shared/message_queue.ts";
import {
  materializeDueSmsCampaigns,
  updateSmsCampaignStatuses,
} from "../_shared/sms_campaigns.ts";
import {
  createEmailImageUrl,
  EMAIL_IMAGE_BUCKET,
  isValidCampaignImage,
  MAX_CAMPAIGN_IMAGE_BYTES,
  renderPartyEmailHtml,
  sendEmail,
} from "../_shared/email.ts";
import {
  type AddressForm,
  formatEventDate,
  renderContactTemplate,
  whatsappTemplateHasFixedTime,
} from "../_shared/message_template.ts";
import {
  normalizeEmailCtaUrl,
  REGISTRATION_URL,
} from "../_shared/registration_url.ts";
import { partyEventLocalTimestamp } from "../_shared/party_event_time.ts";
import { audienceMatches, type AudienceType } from "../_shared/audience.ts";

import {
  linkedSiteEvent,
  loadGroupContacts,
  parseGroupEmails,
  readGroupRows,
} from "./groups.ts";

type MessageChannel = "sms" | "whatsapp" | "email";
type WhatsAppMode = "template" | "text";

type AdminSmsBody = {
  action?: string;
  groupId?: string;
  siteEventId?: string;
  partyEventId?: string;
  emails?: string;
  eventId?: string;
  eventDate?: string;
  audienceType?: AudienceType;
  selectedContactIds?: string[];
  contactId?: string;
  addressForm?: AddressForm;
  channels?: MessageChannel[];
  campaignId?: string;
  name?: string;
  message?: string;
  subject?: string;
  sender?: string;
  scheduledFor?: string;
  sendNow?: boolean;
  phone?: string;
  email?: string;
  limit?: number;
  whatsappMode?: WhatsAppMode;
  whatsappTemplateName?: string;
  whatsappTemplateLanguage?: string;
  whatsappTemplateIncludesTime?: boolean;
  emailCtaEnabled?: boolean;
  emailCtaUrl?: string;
  emailImage?: unknown;
  imageBase64?: string;
  fileName?: string;
};

const MAX_EMAIL_IMAGE_BYTES = MAX_CAMPAIGN_IMAGE_BYTES;
const MAX_EMAIL_IMAGE_REQUEST_BYTES = 1_500_000;

type ContactRow = {
  id: string;
  address_form: AddressForm;
  name: string | null;
  email: string | null;
  phone: string | null;
  active: boolean;
  sms_enabled: boolean;
  email_enabled: boolean;
  created_at?: string;
  preferenceId?: string | null;
  registeredForSelected?: boolean;
};

type RegistrationRow = {
  contact_id: string;
  event_id: string;
};

type AudienceContact = ContactRow & {
  normalizedPhone: string | null;
  registeredForSelected: boolean;
  everRegistered: boolean;
  previouslyRegisteredNotSelected: boolean;
  matches: boolean;
  eligible: boolean;
  smsEligible: boolean;
  whatsappEligible: boolean;
  emailEligible: boolean;
  smsTestModeBlocked: boolean;
};

type ManualDeliveryRow = {
  id: string;
  contact_id: string;
  recipient: string;
  body: string;
};

function nextFridayDate() {
  const now = new Date();
  const bratislava = new Date(
    now.toLocaleString("en-US", { timeZone: "Europe/Bratislava" }),
  );
  const day = bratislava.getDay();
  let daysUntilFriday = (5 - day + 7) % 7;
  if (day === 5 || day === 6) daysUntilFriday = day === 5 ? 7 : 6;
  bratislava.setDate(bratislava.getDate() + daysUntilFriday);
  return bratislava.toISOString().slice(0, 10);
}

function cleanText(value: unknown, maxLength: number) {
  return normalizeMessageText(value).slice(0, maxLength) || null;
}

function messageTooLong(req: Request, limit: number) {
  return json(req, {
    success: false,
    error: `Text správy môže mať najviac ${
      limit.toLocaleString("sk-SK")
    } znakov vrátane doplnených údajov príjemcu.`,
  }, 400);
}

function cleanUuidList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => typeof item === "string" ? item : "")
    .filter((item) => /^[0-9a-f-]{36}$/i.test(item));
}

function cleanUuid(value: unknown) {
  return typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        value,
      )
    ? value
    : null;
}

function cleanEmailImagePath(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const path = (value as Record<string, unknown>).path;
  return typeof path === "string" &&
      /^campaign\/[0-9a-f-]{36}\.jpg$/i.test(path)
    ? path
    : null;
}

function cleanChannels(value: unknown): MessageChannel[] {
  const allowed = new Set<MessageChannel>(["sms", "whatsapp", "email"]);
  if (!Array.isArray(value)) return ["sms"];
  const channels = value.filter((item): item is MessageChannel =>
    typeof item === "string" && allowed.has(item as MessageChannel)
  );
  return [...new Set(channels)];
}

function cleanWhatsAppMode(value: unknown): WhatsAppMode {
  return value === "text" ? "text" : "template";
}

function cleanWhatsAppTemplateName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim().toLowerCase();
  return /^[a-z0-9_]{1,512}$/.test(name) ? name : null;
}

function cleanWhatsAppTemplateLanguage(value: unknown) {
  if (typeof value !== "string") return null;
  const language = value.trim();
  return /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language) ? language : null;
}

function whatsappTemplateParameters(
  contact: AudienceContact,
  event: Record<string, unknown>,
) {
  const firstName = contact.name?.trim().split(/\s+/)[0] || "priateľ";
  return [firstName, formatEventDate(event)];
}

function bratislavaDate(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Europe/Bratislava",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function isValidEmail(value: string | null | undefined) {
  return Boolean(value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
}

function channelStrategy(channels: MessageChannel[]) {
  if (channels.length === 1) {
    if (channels[0] === "email") return "email_only";
    if (channels[0] === "whatsapp") return "whatsapp_only";
    return "sms_only";
  }
  if (channels.includes("sms")) return "sms_then_email";
  return "whatsapp_then_email";
}

function readAdminSmsKey() {
  return Deno.env.get("ADMIN_SMS_KEY")?.trim() ?? "";
}

function requestAdminSmsKey(req: Request) {
  const header = req.headers.get("x-admin-sms-key")?.trim() ?? "";
  const authorization = req.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";

  return header || bearer;
}

function timingSafeEqual(a: string, b: string) {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) return false;

  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left[index] ^ right[index];
  }

  return diff === 0;
}

function registrationCount(
  contacts: AudienceContact[],
  kind: "ever" | "selected",
) {
  return contacts.filter((contact) =>
    kind === "selected" ? contact.registeredForSelected : contact.everRegistered
  ).length;
}

async function sendManualSmsRows(
  admin: any,
  rows: ManualDeliveryRow[],
  sender: string,
  automationId: string,
) {
  const results = [];

  for (const row of rows) {
    const result = await sendInfobipSms(row.recipient, row.body, { sender });
    const status = result.ok === true ? "sent" : "failed";
    const sentAt = result.ok === true ? new Date().toISOString() : null;
    const providerMessageId = result.ok === true
      ? result.providerMessageId
      : null;
    const providerStatus = result.ok === true
      ? result.providerStatus ?? null
      : null;
    const errorCode = result.ok === true ? null : result.errorCode;
    const errorMessage = result.ok === true ? null : result.errorMessage;
    const debugDetails = result.ok === true
      ? null
      : result.debugDetails ?? null;

    await admin
      .schema("invitation")
      .from("message_queue")
      .update({
        status,
        provider: "infobip",
        provider_message_id: providerMessageId,
        attempts: 1,
        last_error: errorMessage,
        sent_at: sentAt,
      })
      .eq("id", row.id);

    await admin
      .schema("invitation")
      .from("message_logs")
      .insert({
        contact_id: row.contact_id,
        automation_id: automationId,
        channel: "sms",
        provider: "infobip",
        status,
        provider_message_id: providerMessageId,
        error_code: errorCode,
        error_message: errorMessage,
        sent_at: sentAt,
        metadata: {
          queue_id: row.id,
          mode: "manual_send",
          debug_details: debugDetails,
          provider_status: providerStatus,
        },
      });

    results.push({
      id: row.id,
      ok: result.ok,
      providerMessageId,
      providerStatus,
      errorCode,
      errorMessage,
      debugDetails,
    });
  }

  return {
    ok: results.every((item) => item.ok),
    processed: results.length,
    results,
  };
}

async function getOrCreateEvent(admin: any, body: AdminSmsBody) {
  if (body.eventId && /^[0-9a-f-]{36}$/i.test(body.eventId)) {
    const { data, error } = await admin
      .schema("invitation")
      .from("party_events")
      .select("id,event_date,title,starts_at,status")
      .eq("id", body.eventId)
      .maybeSingle();
    if (error) throw new Error("Event load failed");
    if (data) return data;
  }

  const eventDate = cleanText(body.eventDate, 10) ?? nextFridayDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    throw new Error("Invalid eventDate");
  }

  const { data, error } = await admin
    .schema("invitation")
    .from("party_events")
    .upsert({
      event_date: eventDate,
      title: "New Level Party",
      starts_at: partyEventLocalTimestamp(eventDate, "18:00"),
      registration_deadline: partyEventLocalTimestamp(eventDate, "00:00"),
      status: "open",
    }, { onConflict: "event_date" })
    .select("id,event_date,title,starts_at,status")
    .single();

  if (error || !data) throw new Error("Event create failed");
  return data;
}

async function loadAudience(
  admin: any,
  eventId: string,
  audienceType: AudienceType,
) {
  const { data: contacts, error: contactsError } = await admin
    .schema("invitation")
    .from("contacts")
    .select(
      "id,name,email,phone,address_form,active,sms_enabled,email_enabled,created_at",
    )
    .order("created_at", { ascending: true })
    .limit(10000);

  if (contactsError || !contacts) throw new Error("Contacts load failed");

  const { data: registrations, error: registrationsError } = await admin
    .schema("invitation")
    .from("party_registrations")
    .select("contact_id,event_id")
    .limit(10000);

  if (registrationsError || !registrations) {
    throw new Error(
      registrationsError?.message
        ? `Registrations load failed: ${registrationsError.message}`
        : "Registrations load failed",
    );
  }

  const registrationRows = registrations as RegistrationRow[];
  const selectedEvent = new Set(
    registrationRows
      .filter((row: RegistrationRow) => row.event_id === eventId)
      .map((row: RegistrationRow) => row.contact_id),
  );
  const ever = new Set(
    registrationRows.map((row: RegistrationRow) => row.contact_id),
  );

  return describeAudience(contacts, audienceType, selectedEvent, ever);
}

function describeAudience(
  contacts: ContactRow[],
  audienceType: AudienceType,
  selectedEvent = new Set<string>(),
  ever = new Set<string>(),
) {
  return contacts.map(
    (contact: ContactRow): AudienceContact => {
      const normalizedPhone = normalizeE164(contact.phone);
      const smsEligibility = smsRecipientEligibility(normalizedPhone);
      const registeredForSelected = contact.registeredForSelected ??
        selectedEvent.has(contact.id);
      const everRegistered = registeredForSelected || ever.has(contact.id);
      const previouslyRegisteredNotSelected = everRegistered &&
        !registeredForSelected;
      const matches = audienceMatches(audienceType, {
        registeredForSelected,
        everRegistered,
      });

      return {
        ...contact,
        normalizedPhone,
        registeredForSelected,
        everRegistered,
        previouslyRegisteredNotSelected,
        matches,
        eligible: Boolean(
          normalizedPhone && contact.active && contact.sms_enabled &&
            smsEligibility.allowed,
        ),
        smsEligible: Boolean(
          normalizedPhone && contact.active && contact.sms_enabled &&
            smsEligibility.allowed,
        ),
        whatsappEligible: Boolean(
          normalizedPhone && contact.active && contact.sms_enabled &&
            Deno.env.get("WHATSAPP_ACCESS_TOKEN")?.trim() &&
            Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim(),
        ),
        emailEligible: Boolean(
          contact.active && contact.email_enabled &&
            isValidEmail(contact.email),
        ),
        smsTestModeBlocked: smsEligibility.testMode && !smsEligibility.allowed,
      };
    },
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders(req) });
  }

  const basics = validateRequestBasics(req);
  if (basics.ok === false) return basics.response;

  const expectedKey = readAdminSmsKey();
  const providedKey = requestAdminSmsKey(req);
  if (!expectedKey || !timingSafeEqual(providedKey, expectedKey)) {
    return json(req, { success: false, error: "Forbidden" }, 403);
  }

  const admin = createAdminClient(readServiceKey());
  if (!admin) {
    return json(req, { success: false, error: "Server not configured" }, 500);
  }

  const parsed = await readJsonBody(req, MAX_EMAIL_IMAGE_REQUEST_BYTES);
  if (!parsed.ok) {
    return json(req, { success: false, error: parsed.error }, 400);
  }

  const body = parsed.data as AdminSmsBody;
  const action = body.action ?? "config";

  const usesEmailCta = body.emailCtaEnabled !== false &&
    (action === "send_test_email" ||
      (action === "manual_send" &&
        cleanChannels(body.channels).includes("email")));
  const emailCtaUrl = usesEmailCta
    ? normalizeEmailCtaUrl(body.emailCtaUrl)
    : null;
  if (
    usesEmailCta && body.emailCtaUrl != null && body.emailCtaUrl !== "" &&
    !emailCtaUrl
  ) {
    return json(req, {
      success: false,
      error: "Zadaj platný odkaz začínajúci https:// alebo http://.",
    }, 400);
  }

  const groupId = cleanUuid(body.groupId);
  if (body.groupId != null && !groupId) {
    return json(req, { success: false, error: "Neplatná skupina." }, 400);
  }
  if (
    groupId &&
    !["list_audience", "manual_send", "import_group_emails", "send_test_email"]
      .includes(action)
  ) {
    return json(req, {
      success: false,
      error: "Táto akcia nepodporuje skupiny.",
    }, 400);
  }
  async function messageAudience() {
    if (groupId) {
      const [siteEvent, contacts] = await Promise.all([
        linkedSiteEvent(admin, groupId),
        loadGroupContacts(admin, groupId),
      ]);
      const date = siteEvent
        ? bratislavaDate(siteEvent.starts_at)!
        : body.eventDate ?? nextFridayDate();
      return {
        event: {
          id: null,
          event_date: date,
          starts_at: siteEvent?.starts_at ??
            partyEventLocalTimestamp(date, "18:00"),
          ...(siteEvent
            ? {
              title: siteEvent.title,
              registrationUrl: siteEvent.registrationUrl,
            }
            : {}),
        },
        contacts: describeAudience(contacts, "custom_selection"),
      };
    }
    const event = await getOrCreateEvent(admin, body);
    return {
      event,
      contacts: await loadAudience(
        admin,
        event.id,
        body.audienceType ?? "all_with_phone",
      ),
    };
  }

  try {
    if (action === "config") {
      return json(req, { success: true, ...smsTestModeConfig() });
    }

    if (action === "upload_email_image") {
      const encoded = typeof body.imageBase64 === "string"
        ? body.imageBase64
        : "";
      if (
        !encoded || encoded.length > Math.ceil(MAX_EMAIL_IMAGE_BYTES / 3) * 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
      ) {
        return json(req, {
          success: false,
          error: "Vyber platnú fotografiu.",
        }, 400);
      }

      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(
          atob(encoded),
          (character) => character.charCodeAt(0),
        );
      } catch {
        return json(req, {
          success: false,
          error: "Obrázok sa nepodarilo spracovať.",
        }, 400);
      }

      if (
        !isValidCampaignImage(bytes)
      ) {
        return json(req, {
          success: false,
          error: "Fotografia musí byť JPEG s veľkosťou do 900 kB.",
        }, 400);
      }

      const path = `campaign/${crypto.randomUUID()}.jpg`;
      const { error } = await admin.storage
        .from(EMAIL_IMAGE_BUCKET)
        .upload(path, bytes, {
          contentType: "image/jpeg",
          cacheControl: "3600",
          upsert: false,
        });
      if (error) throw new Error("Obrázok sa nepodarilo uložiť.");

      const originalFileName = typeof body.fileName === "string"
        ? body.fileName.split(/[\\/]/).pop()?.trim().slice(0, 120)
        : "";
      return json(req, {
        success: true,
        emailImage: {
          path,
          filename: originalFileName || "fotografia.jpg",
        },
      });
    }

    if (action === "email_image_url") {
      const path = cleanEmailImagePath(body.emailImage);
      if (!path) {
        return json(req, {
          success: false,
          error: "Obrázok v koncepte nie je platný.",
        }, 400);
      }
      const { data, error } = await admin.storage
        .from(EMAIL_IMAGE_BUCKET)
        .createSignedUrl(path, 3600);
      if (error || !data?.signedUrl) {
        return json(req, {
          success: false,
          error: "Obrázok sa nepodarilo načítať.",
        }, 404);
      }
      return json(req, { success: true, signedUrl: data.signedUrl });
    }

    if (action === "list_groups") {
      const db = admin.schema("invitation");
      const [groups, siteEvents, partyEvents] = await Promise.all([
        readGroupRows(() =>
          db.from("message_groups").select(
            "id,name,site_event_id,party_event_id",
          )
        ),
        readGroupRows(() =>
          db.from("site_events").select("id,title,starts_at")
        ),
        readGroupRows(() =>
          db.from("party_events").select("id,title,event_date")
        ),
      ]);
      return json(req, { success: true, groups, siteEvents, partyEvents });
    }

    if (action === "create_group") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (
        !name || name.length > 100 || (body.siteEventId && body.partyEventId) ||
        (body.siteEventId != null && !cleanUuid(body.siteEventId)) ||
        (body.partyEventId != null && !cleanUuid(body.partyEventId))
      ) {
        return json(req, {
          success: false,
          error: "Skontroluj názov skupiny a vybranú akciu.",
        }, 400);
      }
      let emails: string[] = [];
      if (body.emails != null && body.emails !== "") {
        try {
          emails = parseGroupEmails(body.emails);
        } catch (error) {
          return json(
            req,
            { success: false, error: (error as Error).message },
            400,
          );
        }
      }
      const { data, error } = await admin.schema("invitation").rpc(
        "create_message_group",
        {
          p_name: name,
          p_site_event_id: body.siteEventId ?? null,
          p_party_event_id: body.partyEventId ?? null,
          p_emails: emails,
        },
      );
      if (error?.code === "23505") {
        return json(req, {
          success: false,
          error: "Skupina s týmto názvom už existuje.",
        }, 409);
      }
      if (error || !data) throw new Error("Skupinu sa nepodarilo vytvoriť.");
      return json(req, { success: true, groupId: data, added: emails.length });
    }

    if (action === "import_group_emails") {
      if (!groupId) {
        return json(req, { success: false, error: "Vyber skupinu." }, 400);
      }
      let emails: string[];
      try {
        emails = parseGroupEmails(body.emails);
      } catch (error) {
        return json(
          req,
          { success: false, error: (error as Error).message },
          400,
        );
      }
      const { error, count } = await admin.schema("invitation").from(
        "message_group_emails",
      )
        .upsert(emails.map((email) => ({ group_id: groupId, email })), {
          onConflict: "group_id,email",
          ignoreDuplicates: true,
          count: "exact",
        });
      if (error) throw new Error("Import emailov sa nepodaril.");
      return json(req, { success: true, added: count });
    }

    if (action === "list_events") {
      const { data, error } = await admin
        .schema("invitation")
        .from("party_events")
        .select("id,event_date,title,starts_at,status")
        .order("event_date", { ascending: false })
        .limit(100);
      if (error) throw new Error("Events load failed");
      return json(req, { success: true, events: data ?? [] });
    }

    if (action === "set_address_form") {
      const contactId = cleanUuid(body.contactId);
      const form = body.addressForm;
      if (
        !contactId ||
        (form !== null && form !== "masculine" && form !== "feminine")
      ) {
        return json(req, {
          success: false,
          error: "Neplatný kontakt alebo rod oslovenia.",
        }, 400);
      }
      const { data, error } = await admin
        .schema("invitation")
        .from("contacts")
        .update({ address_form: form })
        .eq("id", contactId)
        .select("id,address_form")
        .maybeSingle();
      if (error) throw new Error("Rod oslovenia sa nepodarilo uložiť.");
      if (!data) {
        return json(
          req,
          { success: false, error: "Kontakt sa nenašiel." },
          404,
        );
      }
      return json(req, { success: true, contact: data });
    }

    if (action === "list_audience") {
      const { event, contacts } = await messageAudience();
      return json(req, {
        success: true,
        event,
        contacts,
        total: contacts.length,
        totalRegistrations: registrationCount(contacts, "ever"),
        selectedEventRegistrations: registrationCount(contacts, "selected"),
        matching: contacts.filter((contact: AudienceContact) =>
          contact.matches
        ).length,
        eligible: contacts.filter((contact: AudienceContact) =>
          contact.matches && contact.eligible
        ).length,
      });
    }

    if (action === "list_campaigns") {
      await updateSmsCampaignStatuses(admin);
      const { data, error } = await admin
        .schema("invitation")
        .from("sms_campaigns")
        .select(
          "id,automation_id,audience_type,sender,message,scheduled_for,status,queued_count,sent_count,failed_count,last_error,created_at,event:party_events(id,event_date,title,starts_at,status)",
        )
        .in("status", ["queued", "dispatching", "partial", "failed"])
        .order("scheduled_for", { ascending: true })
        .limit(100);

      if (error) throw new Error("Campaigns load failed");
      return json(req, { success: true, campaigns: data ?? [] });
    }

    if (action === "segment_info") {
      return json(req, {
        success: true,
        segmentInfo: smsSegmentInfo(String(body.message ?? "")),
      });
    }

    if (action === "send_test") {
      const phone = cleanText(body.phone, 40);
      const message = normalizeMessageText(body.message);
      if (message.length > MAX_SHORT_MESSAGE_LENGTH) {
        return messageTooLong(req, MAX_SHORT_MESSAGE_LENGTH);
      }
      const sender = normalizeSmsSender(body.sender);
      if (!phone || !message) {
        return json(req, {
          success: false,
          error: "Phone and message are required",
        }, 400);
      }
      if (!sender) {
        return json(req, {
          success: false,
          error: "SMS sender must be 1-11 letters/numbers",
        }, 400);
      }

      const result = await sendInfobipSms(phone, message, { sender });
      const didSend = result.ok === true;
      return json(req, {
        success: didSend,
        status: didSend ? "sent" : "failed",
        provider: "infobip",
        providerMessageId: didSend ? result.providerMessageId : null,
        providerStatus: didSend ? result.providerStatus ?? null : null,
        errorCode: didSend ? null : result.errorCode,
        errorMessage: didSend ? null : result.errorMessage,
        debugDetails: didSend ? null : result.debugDetails ?? null,
      }, didSend ? 200 : 502);
    }

    if (action === "send_test_email") {
      const email = cleanText(body.email, 254)?.toLowerCase() ?? "";
      const subject = cleanText(body.subject, 180) ?? "";
      const message = normalizeMessageText(body.message);
      if (message.length > MAX_EMAIL_BODY_LENGTH) {
        return messageTooLong(req, MAX_EMAIL_BODY_LENGTH);
      }
      const emailImagePath = body.emailImage
        ? cleanEmailImagePath(body.emailImage)
        : null;

      if (!isValidEmail(email)) {
        return json(req, {
          success: false,
          error: "Enter a valid test email",
        }, 400);
      }
      if (!subject) {
        return json(req, {
          success: false,
          error: "Email subject is required",
        }, 400);
      }
      if (!message) {
        return json(req, {
          success: false,
          error: "Message is required",
        }, 400);
      }

      if (body.emailImage && !emailImagePath) {
        return json(req, {
          success: false,
          error: "Obrázok v emaili nie je platný.",
        }, 400);
      }
      const emailImageUrl = emailImagePath
        ? await createEmailImageUrl(admin, emailImagePath)
        : null;
      if (emailImagePath && !emailImageUrl) {
        return json(req, {
          success: false,
          error: "Obrázok v emaili sa nepodarilo sprístupniť.",
        }, 400);
      }

      const siteEvent = groupId ? await linkedSiteEvent(admin, groupId) : null;
      if (
        siteEvent && !siteEvent.registrationUrl && !emailCtaUrl &&
        body.emailCtaEnabled !== false
      ) {
        return json(req, {
          success: false,
          error: "Prepojená akcia nemá zverejnený odkaz na prihlášku.",
        }, 400);
      }
      const result = await sendEmail(
        email,
        subject,
        message,
        renderPartyEmailHtml(subject, message, {
          eventTitle: siteEvent?.title,
          ctaUrl: emailCtaUrl ?? siteEvent?.registrationUrl ?? REGISTRATION_URL,
          showCta: body.emailCtaEnabled !== false,
          ...(emailImageUrl ? { imageUrl: emailImageUrl } : {}),
        }),
      );
      const didSend = result.ok === true;
      return json(req, {
        success: didSend,
        status: didSend ? "sent" : "failed",
        provider: "resend",
        providerMessageId: didSend ? result.providerMessageId : null,
        errorCode: didSend ? null : result.errorCode,
        errorMessage: didSend ? null : result.errorMessage,
      }, didSend ? 200 : 502);
    }

    if (action === "manual_send") {
      const channels = cleanChannels(body.channels);
      const whatsappMode = cleanWhatsAppMode(body.whatsappMode);
      const needsFreeText = channels.some((channel) =>
        channel !== "whatsapp"
      ) ||
        (channels.includes("whatsapp") && whatsappMode === "text");
      const message = needsFreeText ? normalizeMessageText(body.message) : "";
      const limit = messageBodyLimit(channels, whatsappMode);
      if (message.length > limit) return messageTooLong(req, limit);
      const { event, contacts } = await messageAudience();
      const selectedIds = new Set(cleanUuidList(body.selectedContactIds));
      const emailImagePath = body.emailImage
        ? cleanEmailImagePath(body.emailImage)
        : null;
      const emailCtaEnabled = body.emailCtaEnabled !== false;
      const isSiteEvent = groupId && "registrationUrl" in event;
      if (
        channels.includes("email") && isSiteEvent && !event.registrationUrl &&
        emailCtaEnabled && !emailCtaUrl
      ) {
        return json(req, {
          success: false,
          error: "Prepojená akcia nemá zverejnený odkaz na prihlášku.",
        }, 400);
      }
      const whatsappTemplateName = cleanWhatsAppTemplateName(
        body.whatsappTemplateName,
      );
      const whatsappTemplateLanguage = cleanWhatsAppTemplateLanguage(
        body.whatsappTemplateLanguage,
      );
      const whatsappTemplateIncludesTime = whatsappTemplateHasFixedTime(
        whatsappTemplateName,
        body.whatsappTemplateIncludesTime,
      );
      const name = cleanText(body.name, 120) ?? "Manual message";
      const subject = cleanText(body.subject, 180) ??
        (isSiteEvent ? event.title : "New Level Youth");
      const sender = normalizeSmsSender(body.sender);
      const scheduledFor = body.sendNow
        ? new Date().toISOString()
        : cleanText(body.scheduledFor, 40);

      if (!selectedIds.size) {
        return json(req, {
          success: false,
          error: "Select at least one recipient",
        }, 400);
      }
      if (!channels.length) {
        return json(req, {
          success: false,
          error: "Select at least one channel",
        }, 400);
      }
      const imageSupported = channels.includes("email") ||
        (channels.includes("whatsapp") && whatsappMode === "template");
      if (body.emailImage && (!imageSupported || !emailImagePath)) {
        return json(req, {
          success: false,
          error: "Fotografiu možno použiť v emaile alebo WhatsApp šablóne.",
        }, 400);
      }
      if (
        emailImagePath &&
        !await createEmailImageUrl(admin, emailImagePath)
      ) {
        return json(req, {
          success: false,
          error: "Fotografiu sa nepodarilo načítať.",
        }, 400);
      }
      if (needsFreeText && !message) {
        return json(req, { success: false, error: "Message is required" }, 400);
      }
      if (
        channels.includes("whatsapp") && whatsappMode === "template" &&
        (!whatsappTemplateName || !whatsappTemplateLanguage)
      ) {
        return json(req, {
          success: false,
          error: "A valid WhatsApp template name and language are required",
        }, 400);
      }
      if (
        channels.includes("whatsapp") && whatsappMode === "template" &&
        whatsappTemplateIncludesTime &&
        !formatEventDate(event).endsWith(" o 18:00")
      ) {
        return json(req, {
          success: false,
          error:
            "Vybraná šablóna má pevný čas 18:00, ale udalosť začína v inom čase.",
        }, 400);
      }
      if (channels.includes("sms") && !sender) {
        return json(req, {
          success: false,
          error: "SMS sender must be 1-11 letters/numbers",
        }, 400);
      }
      if (!scheduledFor || Number.isNaN(new Date(scheduledFor).getTime())) {
        return json(req, {
          success: false,
          error: "Scheduled time is required",
        }, 400);
      }
      const eventDate = typeof event.event_date === "string"
        ? event.event_date
        : "";
      const sendDate = bratislavaDate(scheduledFor);
      if (!groupId && eventDate && sendDate && sendDate > eventDate) {
        return json(req, {
          success: false,
          error: "Správu nie je možné naplánovať po dátume udalosti.",
        }, 400);
      }

      const recipients = contacts
        .filter((contact: AudienceContact) => selectedIds.has(contact.id))
        .filter((contact: AudienceContact) =>
          (channels.includes("sms") && contact.smsEligible) ||
          (channels.includes("whatsapp") && contact.whatsappEligible) ||
          (channels.includes("email") && contact.emailEligible)
        );

      if (!recipients.length) {
        return json(
          req,
          {
            success: false,
            error: "No eligible recipients for selected channels",
          },
          400,
        );
      }

      const automationId = `manual-sms-${crypto.randomUUID()}`;
      const queuedAt = new Date(scheduledFor).toISOString();
      const candidateRows = recipients.flatMap((contact: AudienceContact) => {
        const bodyText = message
          ? renderContactTemplate(message, contact, event, queuedAt)
          : `[WhatsApp template: ${whatsappTemplateName}]`;
        const baseRow = {
          event_id: null,
          contact_id: groupId ? null : contact.id,
          ...(groupId ? { group_id: groupId } : {}),
          automation_id: automationId,
          body: bodyText,
          status: "queued",
          scheduled_for: queuedAt,
          template_language: null,
          template_parameters: [],
        };
        const contactRows = [];

        if (channels.includes("sms") && contact.smsEligible) {
          contactRows.push({
            ...baseRow,
            channel: "sms",
            recipient: contact.normalizedPhone!,
            template_name: sender,
            subject: name,
          });
        }
        if (channels.includes("whatsapp") && contact.whatsappEligible) {
          contactRows.push({
            ...baseRow,
            channel: "whatsapp",
            recipient: contact.normalizedPhone!,
            template_name: whatsappMode === "template"
              ? whatsappTemplateName
              : null,
            template_language: whatsappMode === "template"
              ? whatsappTemplateLanguage
              : null,
            template_parameters: whatsappMode === "template"
              ? {
                bodyParameters: whatsappTemplateParameters(contact, event),
                eventDate,
                whatsappTemplateIncludesTime,
                ...(emailImagePath
                  ? { whatsappHeaderImagePath: emailImagePath }
                  : {}),
              }
              : [],
            subject: name,
          });
        }
        if (channels.includes("email") && contact.emailEligible) {
          contactRows.push({
            ...baseRow,
            channel: "email",
            recipient: contact.email!,
            template_parameters: {
              ...(emailImagePath ? { emailImagePath } : {}),
              emailCtaEnabled,
              ...(emailCtaUrl ? { emailCtaUrl } : {}),
              ...(isSiteEvent
                ? {
                  emailEventTitle: event.title,
                  emailRegistrationUrl: event.registrationUrl,
                }
                : {}),
            },
            template_name: null,
            subject: renderContactTemplate(subject, contact, event, queuedAt)
              .slice(
                0,
                180,
              ),
          });
        }

        return contactRows;
      });
      const rows = dedupeMessageRecipients(candidateRows);
      const duplicatesSkipped = candidateRows.length - rows.length;

      if (!rows.length) {
        return json(
          req,
          {
            success: false,
            error: "No sendable messages for selected channels",
          },
          400,
        );
      }

      if (rows.some((row) => row.body.trim().length > limit)) {
        return messageTooLong(req, limit);
      }
      const { data: batch, error: batchError } = await admin
        .schema("invitation")
        .from("message_batches")
        .insert({
          event_id: event.id,
          kind: "custom",
          channel_strategy: channelStrategy(channels),
          created_by: null,
        })
        .select("id")
        .single();

      if (batchError || !batch) throw new Error("Batch create failed");

      const { error: queueError } = await admin
        .schema("invitation")
        .from("message_queue")
        .insert(rows.map((row) => ({ ...row, batch_id: batch.id })));

      if (queueError) {
        throw new Error(
          queueError?.message
            ? `Queue insert failed: ${queueError.message}`
            : "Queue insert failed",
        );
      }

      if (!body.sendNow) {
        return json(req, {
          success: true,
          mode: "manual_scheduled",
          automationId,
          queued: rows.length,
          duplicatesSkipped,
          channels,
          whatsappMode: channels.includes("whatsapp") ? whatsappMode : null,
          whatsappTemplateName: whatsappMode === "template"
            ? whatsappTemplateName
            : null,
          scheduledFor: queuedAt,
        });
      }

      const processed = await dispatchDueMessages(
        admin,
        Math.min(rows.length, 50),
        { automationId },
      );

      return json(req, {
        success: processed.ok,
        mode: "manual_now",
        automationId,
        queued: rows.length,
        duplicatesSkipped,
        channels,
        whatsappMode: channels.includes("whatsapp") ? whatsappMode : null,
        whatsappTemplateName: whatsappMode === "template"
          ? whatsappTemplateName
          : null,
        processed,
      }, processed.ok ? 200 : 500);
    }

    if (action === "create_campaign") {
      const message = normalizeMessageText(body.message);
      if (message.length > MAX_SHORT_MESSAGE_LENGTH) {
        return messageTooLong(req, MAX_SHORT_MESSAGE_LENGTH);
      }
      const event = await getOrCreateEvent(admin, body);
      const audienceType = body.audienceType ?? "all_with_phone";
      const selectedIds = new Set(cleanUuidList(body.selectedContactIds));
      const name = cleanText(body.name, 120) ?? "New Level SMS";
      const sender = normalizeSmsSender(body.sender);
      const scheduledFor = body.sendNow
        ? new Date().toISOString()
        : cleanText(body.scheduledFor, 40);

      if (!message) {
        return json(req, { success: false, error: "Message is required" }, 400);
      }
      if (!sender) {
        return json(req, {
          success: false,
          error: "SMS sender must be 1-11 letters/numbers",
        }, 400);
      }
      if (!scheduledFor || Number.isNaN(new Date(scheduledFor).getTime())) {
        return json(req, {
          success: false,
          error: "Scheduled time is required",
        }, 400);
      }

      const automationId =
        `admin-sms-${event.event_date}-${audienceType}-${crypto.randomUUID()}`;

      if (!body.sendNow) {
        if (audienceType === "custom_selection") {
          return json(req, {
            success: false,
            error: "Scheduled campaigns need a dynamic audience type",
          }, 400);
        }

        const { data: campaign, error: campaignError } = await admin
          .schema("invitation")
          .from("sms_campaigns")
          .insert({
            event_id: event.id,
            automation_id: automationId,
            audience_type: audienceType,
            sender,
            message,
            scheduled_for: new Date(scheduledFor).toISOString(),
            status: "queued",
          })
          .select(
            "id,automation_id,audience_type,sender,message,scheduled_for,status,queued_count,sent_count,failed_count,last_error,created_at,event:party_events(id,event_date,title,starts_at,status)",
          )
          .single();

        if (campaignError || !campaign) {
          throw new Error("Campaign create failed");
        }

        return json(req, {
          success: true,
          campaign,
          queued: 0,
          dynamic: true,
        });
      }

      const contacts = await loadAudience(admin, event.id, audienceType);
      const recipients = contacts
        .filter((contact: AudienceContact) =>
          contact.matches && contact.eligible
        )
        .filter((contact: AudienceContact) =>
          selectedIds.size === 0 || selectedIds.has(contact.id)
        );

      if (!recipients.length) {
        return json(
          req,
          { success: false, error: "No eligible recipients" },
          400,
        );
      }

      const { data: batch, error: batchError } = await admin
        .schema("invitation")
        .from("message_batches")
        .insert({
          event_id: event.id,
          kind: "custom",
          channel_strategy: "sms_only",
          created_by: null,
        })
        .select("id")
        .single();

      if (batchError || !batch) throw new Error("Batch create failed");

      const rows = recipients.map((contact: AudienceContact) => ({
        batch_id: batch.id,
        event_id: null,
        contact_id: contact.id,
        automation_id: automationId,
        channel: "sms",
        recipient: contact.normalizedPhone,
        body: renderContactTemplate(message, contact, event, scheduledFor),
        template_name: sender,
        scheduled_for: new Date(scheduledFor).toISOString(),
        subject: name,
      }));

      const { error: queueError } = await admin
        .schema("invitation")
        .from("message_queue")
        .insert(rows);

      if (queueError) {
        throw new Error(
          queueError.message
            ? `Queue insert failed: ${queueError.message}`
            : "Queue insert failed",
        );
      }

      let processed = null;
      if (body.sendNow) {
        processed = await dispatchDueMessages(
          admin,
          Math.min(rows.length, 50),
          { automationId },
        );
      }

      return json(req, {
        success: true,
        batchId: batch.id,
        automationId,
        queued: rows.length,
        processed,
      });
    }

    if (action === "history") {
      const { data, error } = await admin
        .schema("invitation")
        .from("message_queue")
        .select(
          "id,automation_id,channel,recipient,subject,status,provider,provider_message_id,last_error,provider_delivery_status,provider_delivery_at,provider_delivery_error_code,provider_delivery_error,scheduled_for,sent_at,created_at",
        )
        .order("created_at", { ascending: false })
        .limit(Math.min(Number(body.limit ?? 100), 300));

      if (error) throw new Error("History load failed");
      const messages = data ?? [];
      const messageIds = messages
        .filter((message: { channel?: string | null }) =>
          message.channel === "sms"
        )
        .map((message: { provider_message_id?: string | null }) =>
          message.provider_message_id ?? ""
        )
        .filter(Boolean);
      const logsResult = await getInfobipSmsLogs(messageIds);
      const logsById = new Map(
        logsResult.ok ? logsResult.logs.map((log) => [log.messageId, log]) : [],
      );
      const enrichedMessages = messages.map((
        message: { provider_message_id?: string | null },
      ) => {
        const log = message.provider_message_id
          ? logsById.get(message.provider_message_id)
          : null;
        return {
          ...message,
          delivery_status: log?.statusName ?? null,
          delivery_status_group: log?.statusGroup ?? null,
          delivery_description: log?.statusDescription ?? null,
          delivery_error: log?.errorName ?? null,
          delivery_error_group: log?.errorGroup ?? null,
          delivery_error_description: log?.errorDescription ?? null,
          delivery_done_at: log?.doneAt ?? null,
          delivery_sms_count: log?.smsCount ?? null,
          delivery_lookup_error: logsResult.ok ? null : logsResult.errorMessage,
        };
      });

      return json(req, { success: true, messages: enrichedMessages });
    }

    if (action === "update_campaign") {
      const message = normalizeMessageText(body.message);
      if (message.length > MAX_SHORT_MESSAGE_LENGTH) {
        return messageTooLong(req, MAX_SHORT_MESSAGE_LENGTH);
      }
      const campaignId = cleanUuid(body.campaignId);
      const event = await getOrCreateEvent(admin, body);
      const audienceType = body.audienceType ?? "all_with_phone";
      const sender = normalizeSmsSender(body.sender);
      const scheduledFor = cleanText(body.scheduledFor, 40);

      if (!campaignId) {
        return json(
          req,
          { success: false, error: "Campaign id is required" },
          400,
        );
      }
      if (audienceType === "custom_selection") {
        return json(req, {
          success: false,
          error: "Campaign needs a dynamic audience type",
        }, 400);
      }
      if (!message) {
        return json(req, { success: false, error: "Message is required" }, 400);
      }
      if (!sender) {
        return json(req, {
          success: false,
          error: "SMS sender must be 1-11 letters/numbers",
        }, 400);
      }
      if (!scheduledFor || Number.isNaN(new Date(scheduledFor).getTime())) {
        return json(req, {
          success: false,
          error: "Scheduled time is required",
        }, 400);
      }

      const { data: campaign, error } = await admin
        .schema("invitation")
        .from("sms_campaigns")
        .update({
          event_id: event.id,
          audience_type: audienceType,
          sender,
          message,
          scheduled_for: new Date(scheduledFor).toISOString(),
          last_error: null,
        })
        .eq("id", campaignId)
        .eq("status", "queued")
        .select(
          "id,automation_id,audience_type,sender,message,scheduled_for,status,queued_count,sent_count,failed_count,last_error,created_at,event:party_events(id,event_date,title,starts_at,status)",
        )
        .maybeSingle();

      if (error) throw new Error("Campaign update failed");
      if (!campaign) {
        return json(req, {
          success: false,
          error: "Campaign can no longer be edited",
        }, 400);
      }

      return json(req, { success: true, campaign });
    }

    if (action === "cancel_campaign") {
      const campaignId = cleanUuid(body.campaignId);
      if (!campaignId) {
        return json(
          req,
          { success: false, error: "Campaign id is required" },
          400,
        );
      }

      const { data: campaign, error } = await admin
        .schema("invitation")
        .from("sms_campaigns")
        .update({ status: "cancelled" })
        .eq("id", campaignId)
        .in("status", ["queued", "dispatching"])
        .select("automation_id")
        .maybeSingle();

      if (error) throw new Error("Campaign cancel failed");
      if (campaign?.automation_id) {
        await admin
          .schema("invitation")
          .from("message_queue")
          .update({ status: "cancelled" })
          .eq("automation_id", campaign.automation_id)
          .in("status", ["queued", "processing"]);
      }

      return json(req, { success: true });
    }

    if (action === "process_due") {
      const limit = Math.max(1, Math.min(Number(body.limit ?? 20), 50));
      await materializeDueSmsCampaigns(admin, 10);
      const result = await dispatchDueMessages(admin, limit);
      await updateSmsCampaignStatuses(admin);
      return json(req, { success: result.ok, result }, result.ok ? 200 : 500);
    }

    return json(req, { success: false, error: "Unknown action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "SMS admin failed";
    return json(req, { success: false, error: message }, 500);
  }
});
