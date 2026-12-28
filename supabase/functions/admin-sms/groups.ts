import upcomingEvents from "../../../src/content/homepage/upcoming-events.json" with {
  type: "json",
};
import { normalizeEmail } from "../_shared/contact.ts";
import { normalizeE164 } from "../_shared/infobip.ts";
import type { AddressForm } from "../_shared/message_template.ts";

export function parseGroupEmails(text: unknown) {
  if (typeof text !== "string" || text.length > 300_000) {
    throw new Error("Vlož zoznam do 300 000 znakov.");
  }
  const tokens = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (/^"?(e-?mail)"?$/i.test(tokens[0] ?? "")) tokens.shift();
  if (!tokens.length || tokens.length > 2000) {
    throw new Error("Na jeden import vlož 1 až 2 000 emailov.");
  }
  return [
    ...new Set(tokens.map((token) => {
      const email = normalizeEmail(token.replace(/^"([^"]+)"$/, "$1"));
      if (!email.ok || !email.value) {
        throw new Error(
          `Skontroluj neplatnú emailovú adresu „${token.slice(0, 100)}“.`,
        );
      }
      return email.value;
    })),
  ];
}

// PostgREST caps each response. Page in a stable order even for large imports.
export async function readGroupRows<T extends { id: string }>(
  query: () => any,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  while (true) {
    const page = query().order("id").limit(500);
    const response: { data: T[] | null; error: unknown } =
      await (cursor ? page.gt("id", cursor) : page);
    const data: T[] | null = response.data;
    if (response.error || !data) {
      throw new Error("Zoznam pre skupinu sa nepodarilo načítať.");
    }
    rows.push(...data);
    if (data.length < 500) return rows;
    cursor = data[data.length - 1].id;
  }
}

type Member = {
  id: string;
  contact_id: string | null;
  registeredForSelected: boolean;
  name: string | null;
  email: string | null;
  phone: string | null;
};

type Preference = Pick<Member, "id" | "name" | "email" | "phone"> & {
  active: boolean;
  sms_enabled: boolean;
  email_enabled: boolean;
  address_form: AddressForm;
};

export async function loadGroupContacts(admin: any, groupId: string) {
  const db = admin.schema("invitation");
  const [members, contacts] = await Promise.all([
    readGroupRows<Member>(() =>
      db.from("message_group_members")
        .select(
          "id,contact_id,name,email,phone,registeredForSelected:is_registered",
        )
        .eq("group_id", groupId)
    ),
    readGroupRows<Preference>(() =>
      db.from("contacts")
        .select(
          "id,name,email,phone,active,sms_enabled,email_enabled,address_form",
        )
    ),
  ]);
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  const byEmail = new Map(
    contacts.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c]),
  );
  const blockedPhones = new Set(
    contacts.filter((c) => !c.active || !c.sms_enabled)
      .map((c) => normalizeE164(c.phone)).filter(Boolean),
  );

  return members.map((member) => {
    const emailContact = member.email ? byEmail.get(member.email) : undefined;
    const owner =
      (member.contact_id ? byId.get(member.contact_id) : undefined) ??
        emailContact;
    const phone = normalizeE164(member.phone);
    return {
      ...member,
      name: member.name ?? owner?.name ?? null,
      preferenceId: owner?.id ?? null,
      address_form: owner?.address_form ?? null,
      active: owner?.active ?? true,
      email_enabled: (owner?.email_enabled ?? true) &&
        (emailContact?.active ?? true) && (emailContact?.email_enabled ?? true),
      sms_enabled: (owner?.sms_enabled ?? true) &&
        !(phone && blockedPhones.has(phone)),
    };
  });
}

export async function linkedSiteEvent(admin: any, groupId: string) {
  const { data, error } = await admin.schema("invitation").from(
    "message_groups",
  )
    .select("site_event:site_events(slug,title,starts_at)").eq("id", groupId)
    .single();
  if (error || !data) {
    throw new Error("Prepojenú akciu skupiny sa nepodarilo načítať.");
  }
  if (!data.site_event) return null;
  const { slug, title, starts_at } = data.site_event;
  const path = upcomingEvents.events.find((event) => event.slug === slug)
    ?.registrationUrl;
  return {
    title: String(title),
    starts_at: String(starts_at),
    registrationUrl: path?.startsWith("/akcie/")
      ? "https://www.newlevel.church" + path
      : null,
  };
}
