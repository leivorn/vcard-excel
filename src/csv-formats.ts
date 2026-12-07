// Google Contacts and Outlook import CSVs (free). Column names and order follow each
// service's published import template, so the file imports without remapping.

import { birthdayParts, tableToCsv, type Contact, type Typed } from "./vcard";

export { birthdayParts };

const pad2 = (n: number) => String(n).padStart(2, "0");

// ---------------------------------------------------------------- Google Contacts CSV

/** Google's published import template (support.google.com/contacts/answer/15147365), in
 *  its column order. Numbered groups repeat as "E-mail 2 - Label", "E-mail 2 - Value"… */
export const GOOGLE_TEMPLATE = [
  "Name Prefix", "First Name", "Middle Name", "Last Name", "Name Suffix", "Phonetic First Name", "Phonetic Middle Name", "Phonetic Last Name", "Nickname", "File As",
  "E-mail 1 - Label", "E-mail 1 - Value", "Phone 1 - Label", "Phone 1 - Value",
  "Address 1 - Label", "Address 1 - Country", "Address 1 - Street", "Address 1 - Extended Address", "Address 1 - City", "Address 1 - Region", "Address 1 - Postal Code", "Address 1 - PO Box",
  "Organization Name", "Organization Title", "Organization Department", "Birthday",
  "Event 1 - Label", "Event 1 - Value", "Relation 1 - Label", "Relation 1 - Value", "Website 1 - Label", "Website 1 - Value", "Custom Field 1 - Label", "Custom Field 1 - Value",
  "Notes", "Labels",
];

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const GOOGLE_PHONE: Record<string, string> = { mobile: "Mobile", cell: "Mobile", iphone: "Mobile", home: "Home", work: "Work", main: "Main", fax: "Work Fax", pager: "Pager", other: "Other" };
const GOOGLE_PLACE: Record<string, string> = { home: "Home", work: "Work", other: "Other" };

/** Names for a CSV row: a contact known only by a company name stays a company. */
function nameFields(c: Contact) {
  const structured = c.given || c.family || c.middle;
  const first = structured ? c.given : c.fullName && c.fullName !== c.org ? c.fullName : "";
  return { prefix: c.prefix, first, middle: c.middle, last: structured ? c.family : "", suffix: c.suffix };
}

function addressFields(a: Typed) {
  const p = a.parts;
  return p
    ? { street: p.street.replace(/\n/g, ", "), ext: p.ext, city: p.city, region: p.region, postal: p.postal, country: p.country, pobox: p.pobox }
    : { street: a.value, ext: "", city: "", region: "", postal: "", country: "", pobox: "" };
}

export function googleCsv(contacts: Contact[]): string {
  const n = (f: (c: Contact) => number) => contacts.reduce((m, c) => Math.max(m, f(c)), 1);
  const nE = n((c) => c.emails.length);
  const nP = n((c) => c.phones.length);
  const nA = n((c) => c.addresses.length);
  const nW = n((c) => c.urls.length);
  const seq = (k: number, cols: (i: number) => string[]) => Array.from({ length: k }, (_, i) => cols(i + 1)).flat();
  const headers = [
    ...GOOGLE_TEMPLATE.slice(0, 10),
    ...seq(nE, (i) => [`E-mail ${i} - Label`, `E-mail ${i} - Value`]),
    ...seq(nP, (i) => [`Phone ${i} - Label`, `Phone ${i} - Value`]),
    ...seq(nA, (i) => [`Address ${i} - Label`, `Address ${i} - Country`, `Address ${i} - Street`, `Address ${i} - Extended Address`, `Address ${i} - City`, `Address ${i} - Region`, `Address ${i} - Postal Code`, `Address ${i} - PO Box`]),
    ...GOOGLE_TEMPLATE.slice(22, 30),
    ...seq(nW, (i) => [`Website ${i} - Label`, `Website ${i} - Value`]),
    ...GOOGLE_TEMPLATE.slice(32),
  ];
  const rows = contacts.map((c) => {
    const nm = nameFields(c);
    const b = birthdayParts(c.birthday);
    const r: string[] = [nm.prefix, nm.first, nm.middle, nm.last, nm.suffix, "", "", "", c.nickname, ""];
    for (let i = 0; i < nE; i++) {
      const e = c.emails[i];
      r.push(e ? GOOGLE_PLACE[e.type] ?? cap(e.type) : "", e?.value ?? "");
    }
    for (let i = 0; i < nP; i++) {
      const p = c.phones[i];
      r.push(p ? GOOGLE_PHONE[p.type] ?? cap(p.type) : "", p?.value ?? "");
    }
    for (let i = 0; i < nA; i++) {
      const a = c.addresses[i];
      if (!a) {
        r.push("", "", "", "", "", "", "", "");
        continue;
      }
      const f = addressFields(a);
      r.push(GOOGLE_PLACE[a.type] ?? cap(a.type), f.country, f.street, f.ext, f.city, f.region, f.postal, f.pobox);
    }
    r.push(c.org, c.title, "", b ? (b.y ? `${b.y}-${pad2(b.m)}-${pad2(b.d)}` : `--${pad2(b.m)}-${pad2(b.d)}`) : c.birthday, "", "", "", "");
    for (let i = 0; i < nW; i++) r.push(c.urls[i] ? "Website" : "", c.urls[i] ?? "");
    r.push("", "", c.note, "");
    return r;
  });
  return tableToCsv({ headers, rows });
}

// ---------------------------------------------------------------- Outlook CSV

/** The header row of Microsoft's sample CSV for importing contacts into Outlook
 *  ("Create or edit .csv files to import into Outlook"), in its order. */
export const OUTLOOK_HEADERS = [
  "Title", "First Name", "Middle Name", "Last Name", "Suffix", "Company", "Department", "Job Title",
  "Business Street", "Business Street 2", "Business Street 3", "Business City", "Business State", "Business Postal Code", "Business Country/Region",
  "Home Street", "Home Street 2", "Home Street 3", "Home City", "Home State", "Home Postal Code", "Home Country/Region",
  "Other Street", "Other Street 2", "Other Street 3", "Other City", "Other State", "Other Postal Code", "Other Country/Region",
  "Assistant's Phone", "Business Fax", "Business Phone", "Business Phone 2", "Callback", "Car Phone", "Company Main Phone", "Home Fax", "Home Phone", "Home Phone 2", "ISDN", "Mobile Phone", "Other Fax", "Other Phone", "Pager", "Primary Phone", "Radio Phone", "TTY/TDD Phone", "Telex",
  "Account", "Anniversary", "Assistant's Name", "Billing Information", "Birthday", "Business Address PO Box", "Categories", "Children", "Directory Server",
  "E-mail Address", "E-mail Type", "E-mail Display Name", "E-mail 2 Address", "E-mail 2 Type", "E-mail 2 Display Name", "E-mail 3 Address", "E-mail 3 Type", "E-mail 3 Display Name",
  "Gender", "Government ID Number", "Hobby", "Home Address PO Box", "Initials", "Internet Free Busy", "Keywords", "Language", "Location", "Manager's Name", "Mileage", "Notes",
  "Office Location", "Organizational ID Number", "Other Address PO Box", "Priority", "Private", "Profession", "Referred By", "Sensitivity", "Spouse", "User 1", "User 2", "User 3", "User 4", "Web Page",
];

/** Outlook columns tried in order for each kind of number; a number that finds no free
 *  column goes into Notes rather than being dropped. */
const OUTLOOK_PHONE: Record<string, string[]> = {
  mobile: ["Mobile Phone"],
  cell: ["Mobile Phone"],
  iphone: ["Mobile Phone"],
  home: ["Home Phone", "Home Phone 2"],
  work: ["Business Phone", "Business Phone 2"],
  main: ["Primary Phone", "Company Main Phone"],
  fax: ["Business Fax", "Home Fax", "Other Fax"],
  pager: ["Pager"],
  assistant: ["Assistant's Phone"],
  car: ["Car Phone"],
};
const PHONE_SPARE = ["Other Phone", "Mobile Phone", "Home Phone 2", "Business Phone 2", "Primary Phone", "Callback", "Car Phone"];
const OUTLOOK_PLACE: Record<string, string> = { work: "Business", home: "Home" };

export function outlookCsv(contacts: Contact[]): string {
  const col = new Map(OUTLOOK_HEADERS.map((h, i) => [h, i]));
  const rows = contacts.map((c) => {
    const r = OUTLOOK_HEADERS.map(() => "");
    const set = (h: string, v: string) => (r[col.get(h)!] = v);
    const free = (h: string) => !r[col.get(h)!];
    const extra: string[] = [];
    const nm = nameFields(c);
    set("Title", nm.prefix);
    set("First Name", nm.first);
    set("Middle Name", nm.middle);
    set("Last Name", nm.last);
    set("Suffix", nm.suffix);
    set("Company", c.org);
    set("Job Title", c.title);
    for (const p of c.phones) {
      const slot = [...(OUTLOOK_PHONE[p.type] ?? []), ...PHONE_SPARE].find(free);
      if (slot) set(slot, p.value);
      else extra.push(`${cap(p.type) || "Phone"}: ${p.value}`);
    }
    c.emails.forEach((e, i) => {
      if (i < 3) {
        const n = i === 0 ? "" : ` ${i + 1}`;
        set(`E-mail${n} Address`, e.value);
        set(`E-mail${n} Type`, "SMTP");
        set(`E-mail${n} Display Name`, c.fullName || e.value);
      } else extra.push(`E-mail: ${e.value}`);
    });
    for (const a of c.addresses) {
      const place = [OUTLOOK_PLACE[a.type] ?? "Other", "Other", "Home", "Business"].find((p) => free(`${p} Street`) && free(`${p} City`));
      if (!place) {
        extra.push(`Address: ${a.value}`);
        continue;
      }
      const f = addressFields(a);
      set(`${place} Street`, f.street);
      set(`${place} Street 2`, f.ext);
      set(`${place} City`, f.city);
      set(`${place} State`, f.region);
      set(`${place} Postal Code`, f.postal);
      set(`${place} Country/Region`, f.country);
      set(`${place} Address PO Box`, f.pobox);
    }
    const b = birthdayParts(c.birthday);
    if (b?.y) set("Birthday", `${b.m}/${b.d}/${b.y}`);
    else if (c.birthday) extra.push(`Birthday: ${b ? `${pad2(b.m)}-${pad2(b.d)}` : c.birthday}`);
    if (c.urls[0]) set("Web Page", c.urls[0]);
    for (const u of c.urls.slice(1)) extra.push(`Website: ${u}`);
    if (c.nickname) extra.push(`Nickname: ${c.nickname}`);
    set("Notes", [c.note, extra.join("\n")].filter(Boolean).join("\n\n"));
    return r;
  });
  return tableToCsv({ headers: OUTLOOK_HEADERS, rows });
}

