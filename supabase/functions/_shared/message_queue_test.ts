import {
  dedupeMessageRecipients,
  dispatchDueMessages,
  whatsappBodyParameters,
} from "./message_queue.ts";

function assertEquals<T>(actual: T, expected: T) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, received ${
        JSON.stringify(actual)
      }`,
    );
  }
}

Deno.test("claims due messages atomically before dispatching", async () => {
  const calls: unknown[] = [];
  const admin = {
    schema(schema: string) {
      calls.push({ schema });
      return {
        rpc(functionName: string, parameters: Record<string, unknown>) {
          calls.push({ functionName, parameters });
          return Promise.resolve({ data: [], error: null });
        },
      };
    },
  };

  const result = await dispatchDueMessages(admin, 100, {
    automationId: "manual-send-1",
  });

  assertEquals(calls, [
    { schema: "invitation" },
    {
      functionName: "claim_due_messages",
      parameters: {
        p_limit: 50,
        p_automation_id: "manual-send-1",
      },
    },
  ]);
  assertEquals(result, { ok: true, processed: 0, results: [] });
});

Deno.test("deduplicates recipients within each channel", () => {
  const rows = dedupeMessageRecipients([
    { id: "first", channel: "whatsapp", recipient: "+421900000001" },
    { id: "duplicate", channel: "whatsapp", recipient: "+421900000001" },
    { id: "sms", channel: "sms", recipient: "+421900000001" },
    { id: "email", channel: "email", recipient: " Person@Example.com " },
    {
      id: "email-duplicate",
      channel: "email",
      recipient: "person@example.com",
    },
  ]);

  assertEquals(rows.map((row) => row.id), ["first", "sms", "email"]);
});

Deno.test("does not duplicate the fixed time in a WhatsApp template", () => {
  const parameters = {
    bodyParameters: ["Alex", "v piatok 16. októbra o 18:00"],
    eventDate: "2026-10-16",
    whatsappTemplateIncludesTime: true,
  };
  assertEquals(
    whatsappBodyParameters(
      parameters,
      "youth_invitation_sk",
      "2026-10-15T17:00:00Z",
    ),
    ["Alex", "zajtra"],
  );
  assertEquals(
    whatsappBodyParameters({
      ...parameters,
      whatsappTemplateIncludesTime: false,
    }, "youth_out"),
    ["Alex", "v piatok 16. októbra o 18:00"],
  );
  assertEquals(
    whatsappBodyParameters({
      ...parameters,
      whatsappTemplateIncludesTime: true,
    }, "youth_out"),
    ["Alex", "v piatok 16. októbra o 18:00"],
  );
  assertEquals(
    whatsappBodyParameters(
      {
        ...parameters,
        whatsappTemplateIncludesTime: false,
      },
      "youth_invitation",
      "2026-10-15T17:00:00Z",
    ),
    ["Alex", "zajtra"],
  );
  assertEquals(
    whatsappBodyParameters(parameters.bodyParameters, "youth_invitation"),
    ["Alex", "v piatok 16. októbra"],
  );
  assertEquals(
    whatsappBodyParameters(
      { bodyParameters: parameters.bodyParameters },
      "youth_invitation_sk",
    ),
    ["Alex", "v piatok 16. októbra"],
  );
});

Deno.test("scheduled group email uses the linked event for its button, body and heading", async () => {
  const url =
    "https://www.newlevel.church/akcie/silvestrovsky-vecer/#prihlaska";
  const title = "Silvestrovský večer";
  const originalFetch = globalThis.fetch;
  const previousKey = Deno.env.get("RESEND_API_KEY");
  const previousFrom = Deno.env.get("EMAIL_FROM");
  const payloads: { html: string; text: string }[] = [];
  globalThis.fetch = (_input, options) => {
    payloads.push(JSON.parse(String((options as RequestInit)?.body)));
    return Promise.resolve(Response.json({ id: "local-email" }));
  };
  Deno.env.set("RESEND_API_KEY", "local-test");
  Deno.env.set("EMAIL_FROM", "test@example.invalid");
  const customUrl = "https://example.org/prihlaska?zdroj=email#formular";
  const buttons = [
    { emailCtaEnabled: true },
    { emailCtaEnabled: false, emailCtaUrl: customUrl },
    { emailCtaEnabled: true, emailCtaUrl: customUrl },
  ];
  const rows = buttons.map((button, index) => ({
    id: String(index),
    channel: "email",
    contact_id: null,
    recipient: "recipient@example.invalid",
    body: "Prihláška {{registration_url}}",
    subject: title,
    template_parameters: {
      emailEventTitle: title,
      emailRegistrationUrl: url,
      ...button,
    },
  }));
  const db = {
    rpc: () => ({ data: rows }),
    from: () => ({ update: () => ({ eq: () => ({}) }), insert: () => ({}) }),
  };
  try {
    await dispatchDueMessages({ schema: () => db }, rows.length);
    assertEquals(payloads.length, rows.length);
    assertEquals(payloads[0].html.includes(`href="${url}"`), true);
    assertEquals(payloads[0].text.includes(url), true);
    assertEquals(payloads[0].html.includes("New Level Youth"), false);
    assertEquals(payloads[1].html.includes("Potvrdiť účasť"), false);
    assertEquals(payloads[2].html.includes(`href="${customUrl}"`), true);
    assertEquals(payloads[2].text.includes(url), true);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) Deno.env.delete("RESEND_API_KEY");
    else Deno.env.set("RESEND_API_KEY", previousKey);
    if (previousFrom === undefined) Deno.env.delete("EMAIL_FROM");
    else Deno.env.set("EMAIL_FROM", previousFrom);
  }
});
