import { linkedSiteEvent, parseGroupEmails } from "./groups.ts";

Deno.test("group email import accepts single-column exports and pasted lists", () => {
  const values = parseGroupEmails(
    '\uFEFF"Email"\r\n"JANA@example.sk"\r\njana@example.sk; peter@example.sk, third@example.sk',
  );
  if (
    values.join(",") !== "jana@example.sk,peter@example.sk,third@example.sk"
  ) {
    throw new Error("Unexpected normalized email list");
  }
});

Deno.test("group email import rejects invalid, empty and oversized lists as a whole", () => {
  for (
    const input of [
      "email\n",
      "ok@example.sk bad",
      Array(2001).fill("a@example.sk").join(","),
    ]
  ) {
    let rejected = false;
    try {
      parseGroupEmails(input);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error("Invalid import was accepted");
  }
});

Deno.test("the New Year group resolves the published registration page by its database slug", async () => {
  const group = {
    site_event: {
      slug: "silvestrovsky-vecer-2026-12-31",
      title: "Silvestrovský večer",
      starts_at: "2026-12-31T17:00:00Z",
    },
  };
  const query = {
    select: () => query,
    eq: (_field: string, id: string) => {
      if (id !== "selected-group") throw new Error("Wrong group");
      return query;
    },
    single: () => ({ data: group }),
  };
  const event = await linkedSiteEvent(
    { schema: () => ({ from: () => query }) },
    "selected-group",
  );
  if (
    event?.registrationUrl !==
      "https://www.newlevel.church/akcie/silvestrovsky-vecer/#prihlaska"
  ) {
    throw new Error("Wrong registration URL for linked group");
  }
});
