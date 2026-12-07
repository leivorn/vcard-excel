// vCard (.vcf) ⇄ table. Reads vCard 2.1 (quoted-printable, CHARSET, base64), 3.0 and 4.0 —
// what iPhone, Android, Google Contacts, Outlook and old feature phones export — and
// writes vCard 3.0, which every phone and contacts app imports.

import { decodeValue, guessCharset, normCharset, tryUtf8 } from "./charset";

export interface Typed {
  type: string;
  value: string;
  /** An address's separate fields, when it came from a vCard (Outlook and Google import
   *  them split). An address typed into a spreadsheet has none. */
  parts?: AddressParts;
}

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

/** Bytes → text: BOMs first, then strict UTF-8, then the most likely legacy charset. */
export function decodeText(bytes: Uint8Array, charset?: string): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  const forced = normCharset(charset);
  if (forced) return new TextDecoder(forced).decode(bytes).replace(/^﻿/, "");
  const utf8 = tryUtf8(bytes);
  if (utf8 !== null) return utf8.replace(/^﻿/, "");
  return new TextDecoder(guessCharset(bytes)).decode(bytes);
}

/** Which charset `decodeText` would use for these bytes. */
export function sniffCharset(bytes: Uint8Array): { charset: string; guessed: boolean } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { charset: "utf-16le", guessed: false };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { charset: "utf-16be", guessed: false };
  if (tryUtf8(bytes) !== null) return { charset: "utf-8", guessed: false };
  return { charset: guessCharset(bytes), guessed: true };
}

export { looksLikeVcf } from "./detect";

interface Prop {
  group: string;
  name: string;
  params: Record<string, string[]>;
  /** The value as written: text, or (in byte mode) one character per byte. */
  value: string;
}

const QP_HEAD = /QUOTED-PRINTABLE/i;
const B64_HEAD = /ENCODING=(B|BASE64)\b|;BASE64\b/i;
const B64_LINE = /^[A-Za-z0-9+/=]+$/;

/** Unfold continuation lines; vCard 2.1 quoted-printable lines end with "=", and some
 *  2.1 writers continue a base64 photo on lines that aren't indented. */
function logicalLines(text: string): string[] {
  const raw = text.split(/\r\n|\r|\n/);
  const out: string[] = [];
  let b64 = false;
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i];
    if (out.length && (line[0] === " " || line[0] === "\t")) {
      out[out.length - 1] += line.slice(1);
      continue;
    }
    if (b64 && line && line.indexOf(":") < 0 && B64_LINE.test(line)) {
      out[out.length - 1] += line;
      continue;
    }
    const colon = line.indexOf(":");
    const head = colon < 0 ? "" : line.slice(0, colon);
    // Quoted-printable soft breaks.
    if (QP_HEAD.test(head)) while (line.endsWith("=") && i + 1 < raw.length) line = line.slice(0, -1) + raw[++i];
    b64 = B64_HEAD.test(head);
    out.push(line);
  }
  return out;
}

const ENCODINGS = new Set(["QUOTED-PRINTABLE", "BASE64", "B", "8BIT", "7BIT"]);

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
    // vCard 2.1 writes bare parameters: "TEL;CELL;VOICE", "N;QUOTED-PRINTABLE".
    const k = eq < 0 ? (ENCODINGS.has(p.trim().toUpperCase()) ? "ENCODING" : "TYPE") : p.slice(0, eq).trim().toUpperCase();
    const v = eq < 0 ? p : p.slice(eq + 1).replace(/^"|"$/g, "");
    (params[k] ??= []).push(...v.split(",").map((x) => x.trim()).filter(Boolean));
  }
  return { group, name: name.trim().toUpperCase(), params, value };
}

/** Quoted-printable → bytes. Characters that aren't escapes are taken as bytes in byte
 *  mode, or as UTF-8 in text mode (some writers leave accents unescaped). */
function qpBytes(value: string, byteMode: boolean): Uint8Array {
  const out: number[] = [];
  const enc = new TextEncoder();
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    if (ch === 61 /* = */ && /^[0-9A-Fa-f]{2}$/.test(value.slice(i + 1, i + 3))) {
      out.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (ch < 0x80 || byteMode) out.push(ch & 0xff);
    else {
      const cp = value.codePointAt(i)!;
      const s = String.fromCodePoint(cp);
      out.push(...enc.encode(s));
      i += s.length - 1;
    }
  }
  return Uint8Array.from(out);
}

const byteString = (s: string) => {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
};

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

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** The first bytes of base64 data (enough to recognise an image format). */
export function base64Head(data: string, n = 12): number[] {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < data.length && out.length < n; i++) {
    const v = B64.indexOf(data[i]);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}

/** An image type from its first bytes, or null. */
export function sniffImage(data: string): string | null {
  const b = base64Head(data);
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  if (b[0] === 0x42 && b[1] === 0x4d) return "image/bmp";
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return "image/heic";
  return null;
}

export interface ParseOptions {
  /** Called every 1,000 contacts with the count so far. */
  onProgress?: (contacts: number) => void;
}

interface Decoding {
  /** True when `text` holds one character per byte (the file isn't UTF-8). */
  byteMode: boolean;
  /** Charset for values that don't name one. */
  fallback: string;
}

function parseLines(text: string, dec: Decoding, opts: ParseOptions = {}): Contact[] {
  const contacts: Contact[] = [];
  let cur: Contact | null = null;
  let props: Prop[] = [];
  const valueOf = (p: Prop, enc: string | undefined) => {
    const declared = (p.params.CHARSET ?? [])[0] ?? null;
    if (enc === "QUOTED-PRINTABLE") return decodeValue(qpBytes(p.value, dec.byteMode), declared, dec.fallback);
    if (!dec.byteMode || !/[^\x00-\x7f]/.test(p.value)) return p.value;
    return decodeValue(byteString(p.value), declared, dec.fallback);
  };
  const finish = () => {
    if (!cur) return;
    const c = cur;
    // Apple stores custom labels as "itemN.X-ABLabel" next to "itemN.TEL".
    const labels: Record<string, string> = {};
    for (const p of props) if (p.name === "X-ABLABEL" && p.group) labels[p.group] = valueOf(p, (p.params.ENCODING ?? [])[0]?.toUpperCase());
    for (const p of props) {
      const enc = (p.params.ENCODING ?? [])[0]?.toUpperCase();
      if (p.name === "PHOTO") {
        const v = p.value.trim();
        const m = v.match(/^data:([^;,]+)?(?:;[^,]*)?;base64,(.*)$/i);
        if (m) c.photo = { mime: sniffImage(m[2]) ?? m[1] ?? "image/jpeg", data: m[2].replace(/\s+/g, "") };
        else if (enc === "B" || enc === "BASE64") {
          const data = v.replace(/\s+/g, "");
          const t = ((p.params.TYPE ?? p.params.MEDIATYPE ?? ["JPEG"])[0] ?? "JPEG").toLowerCase();
          c.photo = { mime: sniffImage(data) ?? (t.includes("/") ? t : `image/${t === "jpg" ? "jpeg" : t}`), data };
        }
        continue;
      }
      let v = valueOf(p, enc);
      switch (p.name) {
        case "FN":
          c.fullName = unescape(v).trim();
          break;
        case "N": {
          const [family = "", given = "", middle = "", prefix = "", suffix = ""] = splitStructured(v).map((x) => x.trim());
          Object.assign(c, { family, given, middle, prefix, suffix });
          break;
        }
        case "NICKNAME":
          c.nickname = unescape(v);
          break;
        case "ORG":
          c.org = splitStructured(v).map((x) => x.trim()).filter(Boolean).join(", ");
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
          const [pobox = "", ext = "", street = "", city = "", region = "", postal = "", country = ""] = splitStructured(v).map((x) => x.trim());
          const line = [pobox, ext, street, [postal, city].filter(Boolean).join(" "), region, country].map((x) => x.replace(/\n/g, ", ").trim()).filter(Boolean).join(", ");
          if (line) c.addresses.push({ type: typeOf(p, ["HOME", "WORK", "OTHER"], labels), value: line, parts: { pobox, ext, street, city, region, postal, country } });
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
      }
    }
    if (!c.fullName) c.fullName = [c.prefix, c.given, c.middle, c.family, c.suffix].filter(Boolean).join(" ") || c.org || c.emails[0]?.value || c.phones[0]?.value || "";
    contacts.push(c);
    if (opts.onProgress && contacts.length % 1000 === 0) opts.onProgress(contacts.length);
    cur = null;
    props = [];
  };
  for (const line of logicalLines(text)) {
    if (!line.trim()) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN" && p.value.trim().toUpperCase() === "VCARD") {
      // A card that never ended is kept, not merged into the next one.
      if (cur) finish();
      cur = emptyContact();
      props = [];
    } else if (p.name === "END" && p.value.trim().toUpperCase() === "VCARD") finish();
    else if (cur) props.push(p);
  }
  finish();
  return contacts;
}

/** Contacts from vCard text (already decoded; quoted-printable values are decoded with
 *  the charset each line names). */
export function parseVcf(text: string, opts?: ParseOptions): Contact[] {
  return parseLines(text, { byteMode: false, fallback: "utf-8" }, opts);
}

export interface VcfRead {
  contacts: Contact[];
  /** The charset used for values that don't name one. */
  charset: string;
  /** True when the file isn't UTF-8 and names no charset, so `charset` is a guess. */
  guessed: boolean;
}

/**
 * Contacts from the bytes of a .vcf. UTF-8 and UTF-16 files are decoded whole. Other
 * files are read byte by byte, and each value is decoded with the charset its line names
 * (CHARSET=SHIFT_JIS…), else with `charset`, else the charset most lines name, else a
 * guess from the bytes.
 */
export function readVcf(bytes: Uint8Array, charset?: string, opts?: ParseOptions): VcfRead {
  const forced = normCharset(charset);
  const sniff = sniffCharset(bytes);
  if (!forced && !sniff.guessed) return { contacts: parseLines(decodeText(bytes), { byteMode: false, fallback: "utf-8" }, opts), charset: sniff.charset, guessed: false };
  if (forced === "utf-8" || forced === "utf-16le" || forced === "utf-16be") return { contacts: parseLines(new TextDecoder(forced).decode(bytes), { byteMode: false, fallback: "utf-8" }, opts), charset: forced, guessed: false };
  // One character per byte, so line structure (all ASCII) can be read before decoding.
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768) as unknown as number[]);
  let fallback = forced;
  let guessed = false;
  if (!fallback) {
    const named = new Map<string, number>();
    for (const m of text.matchAll(/;CHARSET="?([A-Za-z0-9_.-]+)/gi)) {
      const cs = normCharset(m[1]);
      if (cs && cs !== "utf-8") named.set(cs, (named.get(cs) ?? 0) + 1);
    }
    fallback = [...named].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (!fallback) {
      fallback = sniff.charset;
      guessed = true;
    }
  }
  return { contacts: parseLines(text, { byteMode: true, fallback }, opts), charset: fallback, guessed };
}

// ---------------------------------------------------------------- table form

export interface ContactTable {
  headers: string[];
  rows: string[][];
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** One spelling per kind of phone ("cell" and "iphone" are "mobile"). */
export const normType = (t: string) => {
  const s = t.trim().toLowerCase();
  return s === "cell" || s === "iphone" ? "mobile" : s;
};

const ORDER: Record<"phone" | "email" | "address", string[]> = {
  phone: ["mobile", "work", "home", "main", "fax", "pager", "other"],
  email: ["home", "work", "other"],
  address: ["home", "work", "other"],
};

/** At most this many different custom labels get columns of their own; the rest share "Other". */
const MAX_CUSTOM = 8;

interface TypedColumn {
  type: string;
  nth: number;
}

/** Columns for one kind of value: one per type (and a second "Mobile" column when someone
 *  has two mobiles…), in a fixed order, so every value in a column has the same label. */
function typedColumns(contacts: Contact[], kind: "phone" | "email" | "address"): { cols: TypedColumn[]; typeOf: (t: string) => string } {
  const get = (c: Contact) => (kind === "phone" ? c.phones : kind === "email" ? c.emails : c.addresses);
  const freq = new Map<string, number>();
  for (const c of contacts) for (const t of get(c)) freq.set(normType(t.type), (freq.get(normType(t.type)) ?? 0) + 1);
  const known = ORDER[kind];
  const custom = [...freq.keys()].filter((t) => t && !known.includes(t)).sort((a, b) => freq.get(b)! - freq.get(a)! || a.localeCompare(b));
  const keep = new Set(custom.slice(0, MAX_CUSTOM));
  const typeOf = (t: string) => {
    const n = normType(t);
    return !n || known.includes(n) || keep.has(n) ? n : "other";
  };
  const most = new Map<string, number>();
  for (const c of contacts) {
    const count = new Map<string, number>();
    for (const t of get(c)) {
      const k = typeOf(t.type);
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    for (const [k, n] of count) if (n > (most.get(k) ?? 0)) most.set(k, n);
  }
  const cols: TypedColumn[] = [];
  for (const t of [...known, ...custom.slice(0, MAX_CUSTOM), ""]) for (let i = 0; i < (most.get(t) ?? 0); i++) cols.push({ type: t, nth: i });
  return { cols, typeOf };
}

const KIND_LABEL = { phone: "Phone", email: "Email", address: "Address" };

/**
 * One row per contact. Every phone number, email and address has a column of its own,
 * labelled with its type — "Phone 1 (Mobile)", "Phone 2 (Work)", "Email 1 (Home)" — the
 * way Google and Outlook lay out their CSVs, so a column never mixes kinds of number.
 */
export function contactsToTable(contacts: Contact[]): ContactTable {
  // Middle name and nickname get a column only when someone has one.
  const hasMiddle = contacts.some((c) => c.middle);
  const hasNick = contacts.some((c) => c.nickname);
  const headers = ["Name", "First name", ...(hasMiddle ? ["Middle name"] : []), "Last name", ...(hasNick ? ["Nickname"] : []), "Company", "Job title"];
  const kinds = (["phone", "email", "address"] as const).map((kind) => ({ kind, ...typedColumns(contacts, kind) }));
  for (const { kind, cols } of kinds) cols.forEach((col, i) => headers.push(`${KIND_LABEL[kind]} ${i + 1}${col.type ? ` (${cap(col.type)})` : ""}`));
  headers.push("Birthday", "Website", "Notes");
  const rows = contacts.map((c) => {
    const r = [c.fullName, c.given, ...(hasMiddle ? [c.middle] : []), c.family, ...(hasNick ? [c.nickname] : []), c.org, c.title];
    for (const { kind, cols, typeOf } of kinds) {
      const list = kind === "phone" ? c.phones : kind === "email" ? c.emails : c.addresses;
      const byType = new Map<string, string[]>();
      for (const t of list) {
        const k = typeOf(t.type);
        if (!byType.has(k)) byType.set(k, []);
        byType.get(k)!.push(t.value);
      }
      for (const col of cols) r.push(byType.get(col.type)?.[col.nth] ?? "");
    }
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
  | "phone:main"
  | "phone:fax"
  | "phone:pager"
  | "email:home"
  | "email:work"
  | "email:other"
  | "address:home"
  | "address:work"
  | "address:other"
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
  { value: "phone:main", label: "Main phone" },
  { value: "phone:fax", label: "Fax" },
  { value: "phone:pager", label: "Pager" },
  { value: "phone:other", label: "Other phone" },
  { value: "email:home", label: "Personal email" },
  { value: "email:work", label: "Work email" },
  { value: "email:other", label: "Other email" },
  { value: "address:home", label: "Home address" },
  { value: "address:work", label: "Work address" },
  { value: "address:other", label: "Other address" },
  { value: "birthday", label: "Birthday" },
  { value: "url", label: "Website" },
  { value: "note", label: "Notes" },
];

/** Best guess for a column header (English, plus Google and Outlook CSV headers). */
export function guessTarget(header: string): Target {
  const h = header.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  if (!h) return "";
  if (/\btype\b|\blabel\b/.test(h)) return "";
  // Our own Excel/CSV columns: "Phone 2 (Work)", "Email 1 (Home)", "Address 1 (Other)".
  const own = h.match(/^(phone|e ?mail|address) \d+ \(([^)]*)\)$/);
  if (own) {
    const kind = own[1].startsWith("e") ? "email" : own[1];
    const type = normType(own[2]);
    const ok = kind === "phone" ? ["mobile", "home", "work", "main", "fax", "pager", "other"] : ["home", "work", "other"];
    return `${kind}:${ok.includes(type) ? type : "other"}` as Target;
  }
  if (/^(full name|name|display name|contact|contact name|fn)$/.test(h)) return "fullName";
  if (/(first|given|fore) ?name|^first$|^given$|^vorname$|^prénom$|^nombre$/.test(h)) return "given";
  if (/(last|family|sur) ?name|^surname$|^last$|^nachname$|^apellidos?$/.test(h)) return "family";
  if (/middle/.test(h)) return "middle";
  if (/prefix|salutation|^title prefix/.test(h)) return "prefix";
  if (/suffix/.test(h)) return "suffix";
  if (/nick/.test(h)) return "nickname";
  if (/company|organi[sz]ation|employer|^org/.test(h)) return "org";
  if (/job|position|^title$|role/.test(h)) return "title";
  if (/fax/.test(h)) return "phone:fax";
  if (/pager/.test(h)) return "phone:pager";
  if (/(main|primary|company) ?(phone|tel)/.test(h)) return "phone:main";
  if (/(mobile|cell|handy|móvil)/.test(h)) return "phone:mobile";
  if (/(home|private) ?(phone|tel)/.test(h)) return "phone:home";
  if (/(work|business|office) ?(phone|tel)/.test(h)) return "phone:work";
  if (/phone|tel|telefon|number/.test(h)) return "phone:mobile";
  if (/(work|business|office).*(e ?mail)/.test(h)) return "email:work";
  if (/e ?mail/.test(h)) return "email:home";
  if (/(work|business|office).*(address|street)/.test(h)) return "address:work";
  if (/other.*(address|street)/.test(h)) return "address:other";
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

export function esc(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

const utf8Len = (cp: number) => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4);

/** Fold to 75 octets as RFC 6350 asks (counting UTF-8 bytes, never splitting a character). */
export function fold(line: string) {
  const ascii = !/[^\x00-\x7f]/.test(line);
  if (ascii) {
    if (line.length <= 75) return line;
    const out = [line.slice(0, 75)];
    for (let i = 75; i < line.length; i += 74) out.push(line.slice(i, i + 74));
    return out.join("\r\n ");
  }
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = utf8Len(ch.codePointAt(0)!);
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

export const VTYPE: Record<string, string> = { mobile: "CELL", home: "HOME", work: "WORK", other: "OTHER", fax: "FAX", main: "MAIN", pager: "PAGER", cell: "CELL", iphone: "CELL" };

/** The seven ADR fields: the split fields read from a vCard, else the whole address as the street. */
export function adrFields(a: Typed): string[] {
  const p = a.parts;
  return p ? [p.pobox, p.ext, p.street, p.city, p.region, p.postal, p.country] : ["", "", a.value, "", "", "", ""];
}

// ---------------------------------------------------------------- dates

/** A birthday as year (if any), month, day — from 1990-04-01, 19900401, --04-01, 0401, 04-01. */
export function birthdayParts(v: string): { y: number | null; m: number; d: number } | null {
  const s = v.trim().replace(/T.*$/, "");
  let m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^-{0,2}(\d{2})-?(\d{2})$/);
  if (m) return valid(null, +m[1], +m[2]);
  return null;
}
function valid(y: number | null, m: number, d: number) {
  return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { y, m, d } : null;
}
const pad2 = (n: number) => String(n).padStart(2, "0");

/** A birthday for vCard 3.0: 1990-04-01, or --04-01 without a year. */
export function bday3(v: string): string {
  const b = birthdayParts(v);
  if (!b) return v.trim();
  return b.y ? `${b.y}-${pad2(b.m)}-${pad2(b.d)}` : `--${pad2(b.m)}-${pad2(b.d)}`;
}

export interface WriteOptions {
  /** Embed contact photos (default true). */
  photos?: boolean;
}

/** vCard 3.0. Labels that vCard has no type for ("Assistant", "Oma") are kept the way
 *  iPhone writes them: an item group with an X-ABLabel. */
export function toVcf(contacts: Contact[], opts: WriteOptions = {}): string {
  const lines: string[] = [];
  for (const c of contacts) {
    let item = 0;
    const labelled = (prop: string, type: string, value: string, std: string) => {
      const t = normType(type);
      if (!t || VTYPE[t]) return lines.push(`${prop};TYPE=${std}:${value}`);
      item++;
      lines.push(`item${item}.${prop};TYPE=${std}:${value}`, `item${item}.X-ABLabel:${esc(cap(t))}`);
    };
    lines.push("BEGIN:VCARD", "VERSION:3.0");
    lines.push(`N:${[c.family, c.given, c.middle, c.prefix, c.suffix].map(esc).join(";")}`);
    lines.push(`FN:${esc(c.fullName || [c.given, c.family].filter(Boolean).join(" ") || c.org || "Unnamed")}`);
    if (c.nickname) lines.push(`NICKNAME:${esc(c.nickname)}`);
    if (c.org) lines.push(`ORG:${esc(c.org)}`);
    if (c.title) lines.push(`TITLE:${esc(c.title)}`);
    for (const p of c.phones) labelled("TEL", p.type, p.value, VTYPE[normType(p.type)] ?? "VOICE");
    for (const e of c.emails) labelled("EMAIL", e.type, e.value, `INTERNET${VTYPE[normType(e.type)] ? `,${VTYPE[normType(e.type)]}` : ""}`);
    for (const a of c.addresses) labelled("ADR", a.type, adrFields(a).map(esc).join(";"), VTYPE[normType(a.type)] ?? "HOME");
    for (const u of c.urls) lines.push(`URL:${u}`);
    if (c.birthday) lines.push(`BDAY:${bday3(c.birthday)}`);
    if (c.note) lines.push(`NOTE:${esc(c.note)}`);
    if (c.photo && opts.photos !== false) lines.push(`PHOTO;ENCODING=b;TYPE=${c.photo.mime.split("/")[1]?.toUpperCase() ?? "JPEG"}:${c.photo.data}`);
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
