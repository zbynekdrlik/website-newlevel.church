import { parseGroupEmails } from "./groups.ts";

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
