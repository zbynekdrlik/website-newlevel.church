import {
  corsHeaders,
  createAdminClient,
  json,
  normalizeContact,
  normalizeEmail,
  readJsonBody,
  readServiceKey,
  validateRequestBasics,
} from "../_shared/contact.ts";
import { dispatchSiteEventDiscordNotifications } from "../_shared/site_event_discord.ts";

function registrationDetails(body: Record<string, unknown>, type: string) {
  if (
    (type === "family" || type === "baptism") &&
    (typeof body.requestId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(body.requestId))
  ) {
    return { error: "Invalid registration request ID" };
  }
  if (type === "family") {
    const name = typeof body.familyName === "string"
      ? body.familyName.trim()
      : "";
    const size = body.partySize;
    if (
      name.length < 2 || name.length > 120 || name.includes("\0") ||
      typeof size !== "number" || !Number.isInteger(size) || size < 1 ||
      size > 2_147_483_647
    ) {
      return { error: "Invalid family name or party size" };
    }

    const email = normalizeEmail(body.email);
    if (!email.ok || !email.value) return { error: "Invalid email" };

    const contribution = body.contribution ?? "";
    if (
      typeof contribution !== "string" || contribution.trim().length > 500 ||
      contribution.includes("\0")
    ) {
      return { error: "Invalid contribution" };
    }
    return {
      fields: {
        name,
        family_email: email.value,
        party_size: size,
        contribution: contribution.trim() || null,
        request_id: body.requestId,
      },
      onConflict: "event_id,request_id",
    };
  }

  const contact = normalizeContact(body, "site-event-registration");
  if (
    !contact.ok || !contact.data.name || contact.data.name.length < 2 ||
    !contact.data.phone
  ) {
    return { error: "Invalid contact details" };
  }
  if (type === "baptism") {
    return {
      fields: {
        name: contact.data.name,
        phone: contact.data.phone,
        attendee_email: contact.data.email,
        request_id: body.requestId,
      },
      onConflict: "event_id,request_id",
    };
  }
  if (type !== "individual" || !contact.data.email) {
    return { error: "Invalid registration details" };
  }
  if (typeof body.wantsFood !== "boolean") {
    return { error: "Choose whether you want food" };
  }
  return {
    fields: {
      name: contact.data.name,
      email: contact.data.email,
      phone: contact.data.phone,
      wants_food: body.wantsFood,
    },
    onConflict: "event_id,email",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  const basics = validateRequestBasics(req);
  if (!basics.ok) return basics.response;

  const parsed = await readJsonBody(req);
  if (!parsed.ok) {
    return json(req, { success: false, error: parsed.error }, 400);
  }

  const body = parsed.data;
  const slug = typeof body.eventSlug === "string" ? body.eventSlug.trim() : "";
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) {
    return json(req, { success: false, error: "Invalid event" }, 400);
  }
  const admin = createAdminClient(readServiceKey());
  if (!admin) {
    return json(
      req,
      { success: false, error: "Server is not configured" },
      500,
    );
  }

  const { data: event, error: eventError } = await admin.schema("invitation")
    .from("site_events")
    .select("id,status,registration_closes_at,registration_type")
    .eq("slug", slug).maybeSingle();
  if (eventError) {
    console.error("Site event lookup failed", eventError.code);
    return json(
      req,
      { success: false, error: "Registration is unavailable" },
      500,
    );
  }
  if (!event) {
    return json(req, { success: false, error: "Event was not found" }, 404);
  }
  if (
    event.status !== "open" ||
    Date.now() >= new Date(event.registration_closes_at).getTime()
  ) {
    return json(req, { success: false, error: "Registration is closed" }, 410);
  }

  const details = registrationDetails(body, event.registration_type);
  if ("error" in details) {
    return json(req, { success: false, error: details.error }, 400);
  }

  const { data: registration, error: registrationError } = await admin
    .schema("invitation").from("site_event_registrations")
    .upsert({
      event_id: event.id,
      ...details.fields,
      updated_at: new Date().toISOString(),
    }, { onConflict: details.onConflict })
    .select("id").single();
  if (registrationError || !registration) {
    console.error(
      "Site event registration failed",
      registrationError?.code ?? "no_data",
    );
    return json(req, { success: false, error: "Registration failed" }, 500);
  }

  const discord = await dispatchSiteEventDiscordNotifications(
    admin,
    1,
    registration.id,
  );
  return json(req, {
    success: true,
    discordNotification: discord.sent > 0 ? "sent" : "queued",
  });
});
