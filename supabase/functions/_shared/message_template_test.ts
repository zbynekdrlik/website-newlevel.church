import {
  formatEventDateWithoutTime,
  renderContactTemplate,
} from "./message_template.ts";

function assertEquals<T>(actual: T, expected: T) {
  if (actual !== expected) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, received ${
        JSON.stringify(actual)
      }`,
    );
  }
}

Deno.test("personalizes first name in an email subject", () => {
  const subject = renderContactTemplate(
    "Ahoj {{first_name}}, tu Kristián z New Level Youth",
    { name: "Alex Orinin", email: "alex@example.com", phone: "+421900000000" },
    { event_date: "2026-08-21", title: "New Level Youth" },
  );

  assertEquals(subject, "Ahoj Alex, tu Kristián z New Level Youth");
});

Deno.test("personalizes the baptism invitation using the saved form of address", () => {
  const template =
    "Ahoj {{first_name}} 👋\nAk ešte nie si pokrstený/á, zajtra máš príležitosť.";
  for (
    const [name, address_form, wording] of [
      ["Kristián", "masculine", "nie si pokrstený"],
      ["Lucia", "feminine", "nie si pokrstená"],
      ["Kristián", null, "nemáš za sebou krst"],
      ["Lucia", undefined, "nemáš za sebou krst"],
    ]
  ) {
    assertEquals(
      renderContactTemplate(template, { name, address_form }, null),
      `Ahoj ${name} 👋\nAk ešte ${wording}, zajtra máš príležitosť.`,
    );
  }
});

Deno.test("only inflects authored words with the paired ending", () => {
  const template =
    "{{name}}, si pozvaný/á! Si pripravený/á? https://example.sk/nový/á";
  assertEquals(
    renderContactTemplate(template, {
      name: "Nový/á",
      address_form: "feminine",
    }, null),
    "Nový/á, si pozvaná! Si pripravená? https://example.sk/nový/á",
  );
  assertEquals(
    renderContactTemplate("Nie si pokrstený/á?", {}, null),
    "Nemáš za sebou krst?",
  );
  assertEquals(
    renderContactTemplate("Si pozvaný/á!", {}, null),
    "Si pozvaný/á!",
  );
});

Deno.test("supports whitespace inside subject placeholders", () => {
  const subject = renderContactTemplate(
    "Pozvánka pre {{ first_name }}",
    { name: "Mária Nováková" },
    null,
  );

  assertEquals(subject, "Pozvánka pre Mária");
});

Deno.test("uses a natural greeting when the contact has no name", () => {
  const subject = renderContactTemplate(
    "Ahoj {{first_name}} 👋 prídeš na YOUTH?",
    { name: "" },
    null,
  );

  assertEquals(subject, "Ahoj priateľ 👋 prídeš na YOUTH?");
});

Deno.test("formats an event date naturally in Slovak", () => {
  const message = renderContactTemplate(
    "Stretneme sa {{event_date}}.",
    {},
    { event_date: "2026-09-04", title: "New Level Youth" },
    "2026-08-30T12:00:00+02:00",
  );

  assertEquals(message, "Stretneme sa v piatok 4. septembra o 18:00.");
});

Deno.test("formats the date from starts_at when event_date is unavailable", () => {
  const message = renderContactTemplate(
    "Stretneme sa {{event_date}}.",
    {},
    { starts_at: "2026-09-04T18:30:00+02:00" },
    "2026-08-30T12:00:00+02:00",
  );

  assertEquals(message, "Stretneme sa v piatok 4. septembra o 18:30.");
});

Deno.test("converts a Supabase UTC timestamp to Bratislava time", () => {
  const message = renderContactTemplate(
    "Stretneme sa {{event_date}}.",
    {},
    {
      event_date: "2026-10-02",
      starts_at: "2026-10-02T16:00:00+00:00",
    },
  );

  assertEquals(message, "Stretneme sa v piatok 2. októbra o 18:00.");
});

Deno.test("keeps the absolute date when sent the day before the event", () => {
  const message = renderContactTemplate(
    "Stretneme sa {{event_date}}.",
    {},
    { event_date: "2026-09-04", title: "New Level Youth" },
    "2026-09-03T18:30:00+02:00",
  );

  assertEquals(message, "Stretneme sa v piatok 4. septembra o 18:00.");
});

Deno.test("uses tomorrow for a template that already contains the time", () => {
  const event = { event_date: "2026-10-16", starts_at: "2026-10-16T16:00:00Z" };
  assertEquals(
    formatEventDateWithoutTime(event, "2026-10-15T18:00:00Z"),
    "zajtra",
  );
  assertEquals(
    formatEventDateWithoutTime(event, "2026-10-14T18:00:00Z"),
    "v piatok 16. októbra",
  );
});
