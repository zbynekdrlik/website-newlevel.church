import { messageBodyLimit, normalizeMessageText } from "./message_body.ts";

Deno.test("long email invitations keep their final paragraph and emoji", () => {
  const program = "Program večera. ".repeat(120);
  const message = normalizeMessageText(
    program + "\r\nTešíme sa na vás! :tada:",
  );
  if (message !== program.trimEnd() + "\nTešíme sa na vás! 🎉") {
    throw new Error("Invitation text was lost during normalization");
  }
});

Deno.test("only channels that deliver the free text constrain its length", () => {
  for (const mode of ["template", "text"]) {
    if (messageBodyLimit(["email"], mode) !== 5000) throw new Error("email");
    if (messageBodyLimit(["email", "sms"], mode) !== 1000) {
      throw new Error("SMS");
    }
  }
  if (
    messageBodyLimit(["email", "whatsapp"], "template") !== 5000 ||
    messageBodyLimit(["email", "whatsapp"], "text") !== 1000
  ) {
    throw new Error("Wrong limit for email combined with WhatsApp");
  }
});
