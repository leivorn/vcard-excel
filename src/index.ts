// Public API.
export { parseVcf, decodeText, contactsToTable, tableToCsv, rowsToContacts, toVcf, guessTarget, parseCsv, emptyContact, TARGETS } from "./vcard";
export type { Contact, ContactTable, Target, Typed } from "./vcard";
export { looksLikeVcf } from "./detect";
export { duplicateGroups } from "./dupes";
export { readSheets, rectangular } from "./sheet";
export type { SheetTable } from "./sheet";
export { tableToXlsx } from "./export";
