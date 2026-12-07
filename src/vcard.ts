// vCard (.vcf) ⇄ table. Reads vCard 2.1 (quoted-printable, CHARSET), 3.0 and 4.0 —
// what iPhone, Android, Google Contacts and Outlook export — and writes vCard 3.0,
// which every phone and contacts app imports.

export interface Typed {
  type: string;
  value: string;
}

/** The separate fields of an address read from a vCard (Outlook and Google import them
 *  split). Kept beside the address object rather than on it, so the table form and every
 *  comparison stay the same; an address typed into a spreadsheet has none. */
export const ADDRESS_PARTS = new WeakMap<Typed, AddressParts>();

export interface AddressParts {
  pobox: string;
  ext: string;
  street: string;
  city: string;
  region: string;
  postal: string;
  country: string;
}

export interface Contact {
  fullName: string;
  given: string;
  family: string;
  middle: string;
  prefix: string;
  suffix: string;
  nickname: string;
  org: string;
  title: string;
  phones: Typed[];
  emails: Typed[];
  addresses: Typed[];
  urls: string[];
  birthday: string;
  note: string;
  photo?: { mime: string; data: string };
}

export function emptyContact(): Contact {
  return { fullName: "", given: "", family: "", middle: "", prefix: "", suffix: "", nickname: "", org: "", title: "", phones: [], emails: [], addresses: [], urls: [], birthday: "", note: "" };
}

/** Bytes → text: BOMs first, then strict UTF-8, then Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\ufeff/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export { looksLikeVcf } from "./detect";

interface Prop {
  group: string;
  name: string;
  params: Record<string, string[]>;
  value: string;
}

/** Unfold continuation lines; vCard 2.1 quoted-printable lines end with "=". */
function logicalLines(text: string): string[] {
  const raw = text.split(/\r\n|\r|\n/);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i];
    if (/^[ \t]/.test(line) && out.length) {
      out[out.length - 1] += line.slice(1);
      continue;
    }
    // Quoted-printable soft breaks.
    while (/ENCODING=QUOTED-PRINTABLE/i.test(line.split(":")[0]) && line.endsWith("=") && i + 1 < raw.length) {
      line = line.slice(0, -1) + raw[++i];
    }
    out.push(line);
  }
  return out;
}

function parseLine(line: string): Prop | null {
  // The value starts at the first ":" that isn't inside a quoted parameter.
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') inQuote = !inQuote;
    else if (line[i] === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = head.split(";");
  let name = parts[0];
  let group = "";
  const dot = name.indexOf(".");
  if (dot >= 0) {
    group = name.slice(0, dot);
    name = name.slice(dot + 1);
  }
  const params: Record<string, string[]> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    const k = (eq < 0 ? "TYPE" : p.slice(0, eq)).toUpperCase();
    const v = eq < 0 ? p : p.slice(eq + 1).replace(/^"|"$/g, "");
    (params[k] ??= []).push(...v.split(",").map((x) => x.trim()).filter(Boolean));
  }
  return { group, name: name.toUpperCase(), params, value };
}

function decodeQP(value: string, charset: string) {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(value.charCodeAt(i) & 0xff);
  }
  try {
    return new TextDecoder(charset || "utf-8").decode(Uint8Array.from(bytes));
  } catch {
    return new TextDecoder("utf-8").decode(Uint8Array.from(bytes));
  }
}

function unescape(s: string) {
  return s.replace(/\\([nN,;:\\])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

/** Split on unescaped ";" (structured values such as N and ADR). */
function splitStructured(s: string) {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) {
      cur += s[i] + s[i + 1];
      i++;
    } else if (s[i] === ";") {
      out.push(cur);
      cur = "";
    } else cur += s[i];
  }
  out.push(cur);
  return out.map(unescape);
}

const PHONE_TYPES = ["CELL", "MOBILE", "IPHONE", "HOME", "WORK", "MAIN", "FAX", "PAGER", "OTHER"];

function typeOf(p: Prop, allowed: string[], labels: Record<string, string>): string {
  const types = (p.params.TYPE ?? []).map((t) => t.toUpperCase());
  for (const t of allowed) if (types.includes(t)) return t === "MOBILE" || t === "IPHONE" ? "mobile" : t.toLowerCase();
  const label = p.group ? labels[p.group] : undefined;
  return label ? label.replace(/^_\$!<|>!\$_$/g, "").toLowerCase() : "";
}

export function parseVcf(text: string): Contact[] {
  const contacts: Contact[] = [];
  let cur: Contact | null = null;
  let props: Prop[] = [];
  const finish = () => {
    if (!cur) return;
    const c = cur;
    // Apple stores custom labels as "itemN.X-ABLabel" next to "itemN.TEL".
    const labels: Record<string, string> = {};
    for (const p of props) if (p.name === "X-ABLABEL" && p.group) labels[p.group] = p.value;
    for (const p of props) {
      const enc = (p.params.ENCODING ?? [])[0]?.toUpperCase();
      const charset = (p.params.CHARSET ?? [])[0] ?? "";
      let v = enc === "QUOTED-PRINTABLE" ? decodeQP(p.value, charset) : p.value;
      switch (p.name) {
        case "FN":
          c.fullName = unescape(v);
          break;
        case "N": {
          const [family = "", given = "", middle = "", prefix = "", suffix = ""] = splitStructured(v);
          Object.assign(c, { family, given, middle, prefix, suffix });
          break;
        }
        case "NICKNAME":
          c.nickname = unescape(v);
          break;
        case "ORG":
          c.org = splitStructured(v).filter(Boolean).join(", ");
          break;
        case "TITLE":
          c.title = unescape(v);
          break;
        case "TEL":
          v = v.replace(/^tel:/i, "");
          if (v.trim()) c.phones.push({ type: typeOf(p, PHONE_TYPES, labels), value: unescape(v).trim() });
          break;
        case "EMAIL":
          v = v.replace(/^mailto:/i, "");
          if (v.trim()) c.emails.push({ type: typeOf(p, ["HOME", "WORK", "OTHER"], labels), value: unescape(v).trim() });
          break;
        case "ADR": {
          const [pobox = "", ext = "", street = "", city = "", region = "", postal = "", country = ""] = splitStructured(v);
          const line = [pobox, ext, street, [postal, city].filter(Boolean).join(" "), region, country].map((x) => x.replace(/\n/g, ", ").trim()).filter(Boolean).join(", ");
          if (line) {
            const a: Typed = { type: typeOf(p, ["HOME", "WORK", "OTHER"], labels), value: line };
            ADDRESS_PARTS.set(a, { pobox, ext, street, city, region, postal, country });
            c.addresses.push(a);
          }
          break;
        }
        case "URL":
          if (v.trim()) c.urls.push(unescape(v).trim());
          break;
        case "BDAY":
          c.birthday = v.trim().replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3").replace(/^--/, "");
          break;
        case "NOTE":
          c.note = unescape(v);
          break;
        case "PHOTO": {
          const m = v.match(/^data:([^;,]+)?;base64,(.*)$/i);
          if (m) c.photo = { mime: m[1] || "image/jpeg", data: m[2] };
          else if (enc === "B" || enc === "BASE64") {
            const t = (p.params.TYPE ?? ["JPEG"])[0].toLowerCase();
            c.photo = { mime: t.includes("/") ? t : `image/${t === "jpg" ? "jpeg" : t}`, data: v.replace(/\s+/g, "") };
          }
          break;
        }
      }
    }
    if (!c.fullName) c.fullName = [c.prefix, c.given, c.middle, c.family, c.suffix].filter(Boolean).join(" ") || c.org || c.emails[0]?.value || c.phones[0]?.value || "";
    contacts.push(c);
    cur = null;
    props = [];
  };
  for (const line of logicalLines(text)) {
    if (!line.trim()) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN" && p.value.trim().toUpperCase() === "VCARD") {
      cur = emptyContact();
      props = [];
    } else if (p.name === "END" && p.value.trim().toUpperCase() === "VCARD") finish();
    else if (cur) props.push(p);
  }
  finish();
  return contacts;
}

// ---------------------------------------------------------------- table form

export interface ContactTable {
  headers: string[];
  rows: string[][];
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function contactsToTable(contacts: Contact[]): ContactTable {
  const max = (f: (c: Contact) => number) => Math.min(6, Math.max(0, ...contacts.map(f)));
  const nP = max((c) => c.phones.length);
  const nE = max((c) => c.emails.length);
  const nA = max((c) => c.addresses.length);
  const headers = ["Name", "First name", "Last name", "Company", "Job title"];
  for (let i = 1; i <= nP; i++) headers.push(`Phone ${i}`, `Phone ${i} type`);
  for (let i = 1; i <= nE; i++) headers.push(`Email ${i}`, `Email ${i} type`);
  for (let i = 1; i <= nA; i++) headers.push(`Address ${i}`, `Address ${i} type`);
  headers.push("Birthday", "Website", "Notes");
  const rows = contacts.map((c) => {
    const r = [c.fullName, c.given, c.family, c.org, c.title];
    for (let i = 0; i < nP; i++) r.push(c.phones[i]?.value ?? "", cap(c.phones[i]?.type ?? ""));
    for (let i = 0; i < nE; i++) r.push(c.emails[i]?.value ?? "", cap(c.emails[i]?.type ?? ""));
    for (let i = 0; i < nA; i++) r.push(c.addresses[i]?.value ?? "", cap(c.addresses[i]?.type ?? ""));
    r.push(c.birthday, c.urls.join(" "), c.note);
    return r;
  });
  return { headers, rows };
}

export function tableToCsv(t: ContactTable) {
  const cell = (s: string) => {
    let v = s ?? "";
    // Phone numbers often start with "+": keep them as text, but never let a value run as a formula.
    if (/^[=@\t\r]/.test(v) || (/^[+-]/.test(v) && !/^[+-][\d\s().-]+$/.test(v))) v = `'${v}`;
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return "\ufeff" + [t.headers, ...t.rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- spreadsheet → vCard

export type Target =
  | "fullName"
  | "given"
  | "family"
  | "middle"
  | "prefix"
  | "suffix"
  | "nickname"
  | "org"
  | "title"
  | "phone:mobile"
  | "phone:home"
  | "phone:work"
  | "phone:other"
  | "email:home"
  | "email:work"
  | "email:other"
  | "address:home"
  | "address:work"
  | "birthday"
  | "url"
  | "note"
  | "";

export const TARGETS: { value: Target; label: string }[] = [
  { value: "", label: "— skip —" },
  { value: "fullName", label: "Full name" },
  { value: "given", label: "First name" },
  { value: "middle", label: "Middle name" },
  { value: "family", label: "Last name" },
  { value: "prefix", label: "Name prefix" },
  { value: "suffix", label: "Name suffix" },
  { value: "nickname", label: "Nickname" },
  { value: "org", label: "Company" },
  { value: "title", label: "Job title" },
  { value: "phone:mobile", label: "Mobile phone" },
  { value: "phone:home", label: "Home phone" },
  { value: "phone:work", label: "Work phone" },
  { value: "phone:other", label: "Other phone" },
  { value: "email:home", label: "Personal email" },
  { value: "email:work", label: "Work email" },
  { value: "email:other", label: "Other email" },
  { value: "address:home", label: "Home address" },
  { value: "address:work", label: "Work address" },
  { value: "birthday", label: "Birthday" },
  { value: "url", label: "Website" },
  { value: "note", label: "Notes" },
];

/** Best guess for a column header (English, plus Google and Outlook CSV headers). */
export function guessTarget(header: string): Target {
  const h = header.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  if (!h) return "";
  if (/\btype\b|\blabel\b/.test(h)) return "";
  if (/^(full name|name|display name|contact|contact name|fn)$/.test(h)) return "fullName";
  if (/(first|given|fore) ?name|^first$|^given$|^vorname$|^prénom$|^nombre$/.test(h)) return "given";
  if (/(last|family|sur) ?name|^surname$|^last$|^nachname$|^apellidos?$/.test(h)) return "family";
  if (/middle/.test(h)) return "middle";
  if (/prefix|salutation|^title prefix/.test(h)) return "prefix";
  if (/suffix/.test(h)) return "suffix";
  if (/nick/.test(h)) return "nickname";
  if (/company|organi[sz]ation|employer|^org/.test(h)) return "org";
  if (/job|position|^title$|role/.test(h)) return "title";
  if (/fax/.test(h)) return "phone:other";
  if (/(mobile|cell|handy|móvil)/.test(h)) return "phone:mobile";
  if (/(home|private) ?(phone|tel)/.test(h)) return "phone:home";
  if (/(work|business|office) ?(phone|tel)/.test(h)) return "phone:work";
  if (/phone|tel|telefon|number/.test(h)) return "phone:mobile";
  if (/(work|business|office).*(e ?mail)/.test(h)) return "email:work";
  if (/e ?mail/.test(h)) return "email:home";
  if (/(work|business|office).*(address|street)/.test(h)) return "address:work";
  if (/address|street|addr/.test(h)) return "address:home";
  if (/birth|bday|dob/.test(h)) return "birthday";
  if (/web|url|site|homepage/.test(h)) return "url";
  if (/note|comment|remark/.test(h)) return "note";
  return "";
}

export function rowsToContacts(rows: string[][], mapping: Target[]): Contact[] {
  const out: Contact[] = [];
  for (const row of rows) {
    const c = emptyContact();
    mapping.forEach((t, i) => {
      const v = (row[i] ?? "").toString().trim();
      if (!t || !v) return;
      const [kind, type] = t.split(":");
      if (kind === "phone") c.phones.push({ type, value: v });
      else if (kind === "email") c.emails.push({ type, value: v });
      else if (kind === "address") c.addresses.push({ type, value: v });
      else if (kind === "url") c.urls.push(v);
      else (c as unknown as Record<string, string>)[kind] = v;
    });
    if (!c.fullName) c.fullName = [c.prefix, c.given, c.middle, c.family, c.suffix].filter(Boolean).join(" ") || c.org;
    if (c.fullName || c.phones.length || c.emails.length) out.push(c);
  }
  return out;
}

function esc(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** Fold to 75 octets as RFC 6350 asks (counting UTF-8 bytes, never splitting a character). */
function fold(line: string) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const VTYPE: Record<string, string> = { mobile: "CELL", home: "HOME", work: "WORK", other: "OTHER", fax: "FAX", main: "MAIN", pager: "PAGER", cell: "CELL" };

export function toVcf(contacts: Contact[]): string {
  const lines: string[] = [];
  for (const c of contacts) {
    lines.push("BEGIN:VCARD", "VERSION:3.0");
    lines.push(`N:${[c.family, c.given, c.middle, c.prefix, c.suffix].map(esc).join(";")}`);
    lines.push(`FN:${esc(c.fullName || [c.given, c.family].filter(Boolean).join(" ") || c.org || "Unnamed")}`);
    if (c.nickname) lines.push(`NICKNAME:${esc(c.nickname)}`);
    if (c.org) lines.push(`ORG:${esc(c.org)}`);
    if (c.title) lines.push(`TITLE:${esc(c.title)}`);
    for (const p of c.phones) lines.push(`TEL;TYPE=${VTYPE[p.type] ?? "VOICE"}:${p.value}`);
    for (const e of c.emails) lines.push(`EMAIL;TYPE=INTERNET${e.type && VTYPE[e.type] ? `,${VTYPE[e.type]}` : ""}:${e.value}`);
    for (const a of c.addresses) lines.push(`ADR;TYPE=${VTYPE[a.type] ?? "HOME"}:;;${esc(a.value)};;;;`);
    for (const u of c.urls) lines.push(`URL:${u}`);
    if (c.birthday) lines.push(`BDAY:${c.birthday}`);
    if (c.note) lines.push(`NOTE:${esc(c.note)}`);
    if (c.photo) lines.push(`PHOTO;ENCODING=b;TYPE=${c.photo.mime.split("/")[1]?.toUpperCase() ?? "JPEG"}:${c.photo.data}`);
    lines.push("END:VCARD");
  }
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Minimal RFC 4180 CSV reader (quotes, doubled quotes, CRLF), with delimiter sniffing. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}
