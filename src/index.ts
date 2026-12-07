// Public API.
export { parseVcf, decodeText, sniffCharset, contactsToTable, tableToCsv, rowsToContacts, toVcf, guessTarget, parseCsv, emptyContact, TARGETS } from "./vcard";
export { googleCsv, outlookCsv, GOOGLE_TEMPLATE, OUTLOOK_HEADERS } from "./csv-formats";
export { guessCharset, normCharset, PICKABLE as CHARSETS } from "./charset";
export type { Contact, ContactTable, Target, Typed } from "./vcard";
export { looksLikeVcf } from "./detect";
export { duplicateGroups } from "./dupes";
export { readSheets, rectangular } from "./sheet";
export type { SheetTable } from "./sheet";
export { tableToXlsx } from "./export";
