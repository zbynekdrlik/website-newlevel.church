import { buildRegistrationUrl } from "./registration_url.ts";

function eventDateParts(event: Record<string, unknown> | null) {
  const eventDate = typeof event?.event_date === "string"
    ? event.event_date
    : "";
  const startsAt = typeof event?.starts_at === "string" ? event.starts_at : "";
  const rawDate = eventDate || startsAt;
  if (!rawDate) return null;

  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? new Date(`${rawDate}T12:00:00+02:00`)
    : new Date(rawDate);
  if (Number.isNaN(parsedDate.getTime())) return null;

  const weekday = new Intl.DateTimeFormat("sk-SK", {
    weekday: "long",
    timeZone: "Europe/Bratislava",
  }).format(parsedDate);
  const formattedDate = new Intl.DateTimeFormat("sk-SK", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Bratislava",
  }).format(parsedDate);
  const parsedStartsAt = startsAt ? new Date(startsAt) : null;
  const localTime = parsedStartsAt && !Number.isNaN(parsedStartsAt.getTime())
    ? new Intl.DateTimeFormat("sk-SK", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "Europe/Bratislava",
    }).format(parsedStartsAt)
    : "18:00";

  return { weekday, formattedDate, localTime };
}

function bratislavaDay(value: Date | string) {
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

export function formatEventDate(
  event: Record<string, unknown> | null,
  _sentAt: Date | string = new Date(),
) {
  const parts = eventDateParts(event);
  if (!parts) {
    return typeof event?.event_date === "string"
      ? event.event_date
      : typeof event?.starts_at === "string"
      ? event.starts_at
      : "";
  }
  return `v ${parts.weekday} ${parts.formattedDate} o ${parts.localTime}`;
}

export function formatEventDateWithoutTime(
  event: Record<string, unknown> | null,
  sentAt: Date | string = new Date(),
) {
  const parts = eventDateParts(event);
  if (!parts) return formatEventDate(event).replace(/ o \d{1,2}:\d{2}$/, "");

  const eventDay = typeof event?.event_date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(event.event_date)
    ? event.event_date
    : typeof event?.starts_at === "string"
    ? bratislavaDay(event.starts_at)
    : null;
  const sendDay = bratislavaDay(sentAt);
  if (eventDay && sendDay) {
    const daysUntilEvent = (Date.parse(`${eventDay}T00:00:00Z`) -
      Date.parse(`${sendDay}T00:00:00Z`)) / 86_400_000;
    if (daysUntilEvent === 1) return "zajtra";
  }
  return `v ${parts.weekday} ${parts.formattedDate}`;
}

export function whatsappTemplateHasFixedTime(
  templateName: string | null | undefined,
  requested: unknown,
) {
  const name = templateName?.trim().toLowerCase();
  if (name === "youth_invitation" || name === "youth_invitation_sk") {
    return true;
  }
  if (name === "youth_out") return false;
  return requested === true;
}

export type AddressForm = "masculine" | "feminine" | null;

export function renderAddressForms(text: string, form: unknown) {
  if (form === "masculine" || form === "feminine") {
    const ending = form === "masculine" ? "ý" : "á";
    return text.replace(
      /(?<![\p{L}\p{N}_/])(\p{L}+)ý\/á(?![\p{L}\p{N}_/])/gu,
      (_word, stem: string) => stem + ending,
    );
  }
  // This common invitation has a natural gender-neutral equivalent.
  return text.replace(
    /(?<![\p{L}\p{N}_/])([Nn])ie si pokrstený\/á(?![\p{L}\p{N}_/])/gu,
    (_phrase, initial: string) => initial + "emáš za sebou krst",
  );
}

export function renderContactTemplate(
  template: string,
  contact: Record<string, unknown>,
  event: Record<string, unknown> | null,
  sentAt: Date | string = new Date(),
) {
  const name = typeof contact.name === "string" ? contact.name : "";
  const values: Record<string, string> = {
    name,
    first_name: name.trim().split(/\s+/)[0] || "priateľ",
    email: typeof contact.email === "string" ? contact.email : "",
    phone: typeof contact.phone === "string" ? contact.phone : "",
    event_name: String(event?.title ?? "New Level Party"),
    event_date: formatEventDate(event, sentAt),
    registration_url: event && "registrationUrl" in event
      ? String(event.registrationUrl ?? "")
      : buildRegistrationUrl({
        name,
        email: typeof contact.email === "string" ? contact.email : null,
        phone: typeof contact.phone === "string" ? contact.phone : null,
      }),
  };

  return renderAddressForms(template, contact.address_form).replace(
    /\{\{\s*([a-z_]+)\s*\}\}/g,
    (_match, key: string) => values[key] ?? "",
  );
}
