export const REGISTRATION_URL =
  "https://www.newlevel.church/youth/#registracia";

type RegistrationContact = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
};

export function buildRegistrationUrl(_contact?: RegistrationContact) {
  return REGISTRATION_URL;
}

export function normalizeEmailCtaUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!/^https?:\/\//i.test(raw) || /[\s\\]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
