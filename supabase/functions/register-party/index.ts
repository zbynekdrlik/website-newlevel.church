import {
  corsHeaders,
  createAdminClient,
  json,
  normalizeContact,
  readJsonBody,
  readServiceKey,
  validateRequestBasics,
} from "../_shared/contact.ts";
import { dispatchPartyDiscordNotifications } from "../_shared/party_discord.ts";
import { renderPartyEmailHtml, sendEmail } from "../_shared/email.ts";
import {
  createCancellationToken,
  readCancellationToken,
} from "./cancellation.ts";

function nextFridayDate() {
  const now = new Date();
  const bratislava = new Date(
    now.toLocaleString("en-US", { timeZone: "Europe/Bratislava" }),
  );
  const day = bratislava.getDay();
  let daysUntilFriday = (5 - day + 7) % 7;
  // A registration made on Friday still belongs to that day's party.
  if (day === 6) daysUntilFriday = 6;
  bratislava.setDate(bratislava.getDate() + daysUntilFriday);
  return bratislava.toISOString().slice(0, 10);
}

function boolish(value: unknown) {
  return value === true ||
    ["ano", "áno", "true", "on", "1", "yes"].includes(
      String(value ?? "").trim().toLowerCase(),
    );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  const admin = createAdminClient(readServiceKey());
  if (!admin) {
    return json(
      req,
      { success: false, error: "Server is not configured" },
      500,
    );
  }

  if (req.method === "GET") {
    const requestedDate = new URL(req.url).searchParams.get("eventDate");
    const eventDate = requestedDate || nextFridayDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      return json(req, { success: false, error: "Invalid eventDate" }, 400);
    }

    const { data, error } = await (admin as any).rpc(
      "get_party_food_registration_count",
      { p_event_date: eventDate },
    );
    if (error || !Number.isSafeInteger(data) || data < 0) {
      return json(req, { success: false, error: "Count failed" }, 500);
    }

    return json(req, {
      success: true,
      eventDate,
      count: data,
    });
  }

  const basics = validateRequestBasics(req);
  if (!basics.ok) return basics.response;

  const parsed = await readJsonBody(req);
  if (!parsed.ok) {
    return json(req, { success: false, error: parsed.error }, 400);
  }

  const body = parsed.data;
  if (body.action === "request-cancellation") {
    const email = typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return json(req, { success: false, error: "Invalid email" }, 400);
    }
    if (!Deno.env.get("RESEND_API_KEY") || !Deno.env.get("EMAIL_FROM")) {
      return json(req, { success: false, error: "Email is unavailable" }, 503);
    }

    const eventDate = nextFridayDate();
    const registrations = await admin.schema("invitation")
      .from("party_registrations")
      .select("id,registered_at,attendee_name,party_events!inner(event_date)")
      .eq("attendee_email", email)
      .eq("party_events.event_date", eventDate)
      .order("attendee_name").order("id");
    if (registrations.error) {
      console.error(
        "Party cancellation lookup failed",
        registrations.error.code,
      );
      return json(
        req,
        { success: false, error: "Cancellation request failed" },
        500,
      );
    }

    const subject = "Odhlásenie z New Level Youth";
    const message =
      "Vyber osobu, ktorú chceš odhlásiť z piatkovej Youth, a potvrď odhlásenie. Každý odkaz platí 1 hodinu. Ak si o odhlásenie nepožiadal(a), tento e-mail ignoruj.";
    // Keep even a large group's plain-text emails within the provider helper's 5,000-character limit.
    const rows = registrations.data;
    for (let start = 0; start < rows.length; start += 8) {
      const links = await Promise.all(
        rows.slice(start, start + 8).map(async (row) => {
          const token = await createCancellationToken({
            registrationId: row.id,
            registeredAt: row.registered_at,
            eventDate,
          }, readServiceKey());
          return {
            url: `https://newlevel.church/youth/#registracia?cancel=${token}`,
            label: row.attendee_name
              ? `Odhlásiť – ${row.attendee_name}`
              : "Odhlásiť osobu",
          };
        }),
      );
      const sent = await sendEmail(
        email,
        subject,
        [message, ...links.map(({ label, url }) => `${label}\n${url}`)].join(
          "\n\n",
        ),
        renderPartyEmailHtml(subject, message, {
          links,
          showCta: false,
          preheader: subject,
        }),
        { timeoutMs: 10000 },
      );
      if (!sent.ok) {
        console.error("Party cancellation email failed", sent.errorCode);
      }
    }
    // The response does not reveal whether an address is registered.
    return json(req, { success: true });
  }

  if (body.action === "cancel") {
    const token = typeof body.token === "string" ? body.token : "";
    const claim = await readCancellationToken(token, readServiceKey());
    if (!claim) {
      return json(
        req,
        { success: false, error: "Invalid or expired link" },
        410,
      );
    }
    const deleted = await admin.schema("invitation")
      .from("party_registrations").delete()
      .eq("id", claim.registrationId)
      .eq("registered_at", claim.registeredAt)
      .select("id").maybeSingle();
    if (deleted.error) {
      console.error("Party cancellation delete failed", deleted.error.code);
      return json(req, { success: false, error: "Cancellation failed" }, 500);
    }
    if (!deleted.data) {
      return json(
        req,
        { success: false, error: "Invalid or expired link" },
        410,
      );
    }
    return json(req, { success: true, eventDate: claim.eventDate });
  }

  if (body.action !== undefined) {
    return json(req, { success: false, error: "Invalid action" }, 400);
  }

  const eventDate = typeof body.eventDate === "string" && body.eventDate
    ? body.eventDate
    : nextFridayDate();

  const contact = normalizeContact({
    name: body.name ?? body.fullName ?? body.full_name,
    email: body.email,
    phone: body.phone,
  }, "party-registration");
  if (!contact.ok || !contact.data.name) {
    return json(req, {
      success: false,
      error: contact.ok ? "Name is required" : contact.error,
    }, 400);
  }
  const wantsFood = boolish(
    body.food_registration ?? body.wantsFood ?? body.food,
  );
  const { data: registrationId, error } = await (admin as any).rpc(
    "upsert_party_registration",
    {
      p_event_date: eventDate,
      p_name: contact.data.name,
      p_email: contact.data.email,
      // Match legacy phone-only registrations using the same local or international input.
      p_phone: typeof body.phone === "string" ? body.phone.trim() : null,
      p_wants_food: wantsFood,
      p_message: typeof body.message === "string" ? body.message : null,
      p_source: "party-registration",
    },
  );

  if (error) {
    const invalid = error.code === "22023";
    return json(req, {
      success: false,
      error: invalid ? "Invalid registration" : "Registration failed",
    }, invalid ? 400 : 500);
  }

  const discord = await dispatchPartyDiscordNotifications(
    admin,
    1,
    registrationId as string,
  );
  let notificationSent = discord.sent > 0;
  if (discord.ok && discord.processed === 0) {
    // An unchanged retry has no new outbox entry to dispatch.
    const notification = await admin.schema("invitation")
      .from("party_discord_notifications").select("status")
      .eq("registration_id", registrationId).maybeSingle();
    notificationSent = notification.data?.status === "sent";
  }
  const { data: count, error: countError } = await (admin as any).rpc(
    "get_party_food_registration_count",
    { p_event_date: eventDate },
  );

  return json(req, {
    success: true,
    eventDate,
    discordNotification: notificationSent ? "sent" : "queued",
    ...(!countError && Number.isSafeInteger(count) && count >= 0
      ? { count }
      : {}),
  });
});
