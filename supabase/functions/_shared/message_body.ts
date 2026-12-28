import { expandSmsEmojiShortcodes } from "./emoji.ts";

export const MAX_EMAIL_BODY_LENGTH = 5_000;
export const MAX_SHORT_MESSAGE_LENGTH = 1_000;

export function messageBodyLimit(
  channels: readonly string[],
  whatsappMode: string,
) {
  const usesShortText = channels.includes("sms") ||
    (channels.includes("whatsapp") && whatsappMode === "text");
  return channels.includes("email") && !usesShortText
    ? MAX_EMAIL_BODY_LENGTH
    : MAX_SHORT_MESSAGE_LENGTH;
}

export function normalizeMessageText(value: unknown) {
  if (typeof value !== "string") return "";
  return expandSmsEmojiShortcodes(
    value
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}
