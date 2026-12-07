# vcard-excel

Convert vCard (.vcf 2.1/3.0/4.0) contacts to a spreadsheet table and back, with column matching, duplicate detection and Excel/CSV export.

**Try it in the browser:** [unstuckfile.com/vcf-to-excel](https://unstuckfile.com/vcf-to-excel) — the same code, running on your device, nothing uploaded.

## Install

```sh
npm install vcard-excel
```

## Usage

```ts
import { parseVcf, decodeText, contactsToTable, tableToCsv, toVcf, guessTarget, rowsToContacts } from "vcard-excel";

// vCard → table
const contacts = parseVcf(decodeText(vcfBytes));
const table = contactsToTable(contacts); // { headers, rows }
const csv = tableToCsv(table);

// table → vCard
const [header, ...rows] = myRows;
const mapping = header.map(guessTarget); // "First Name" → given, "Mobile Phone" → phone:mobile …
const vcf = toVcf(rowsToContacts(rows, mapping));
```

## What it handles

- Reads vCard 2.1 (quoted-printable, charsets), 3.0 and 4.0, including Apple's item/X-ABLabel groups and embedded photos.
- Writes vCard 3.0 with lines folded at 75 bytes, which iPhone, Android, Google and Outlook import.
- readSheets and tableToXlsx run in the browser (they use read-excel-file and write-excel-file's browser builds).

## Credits

Written from RFC 6350 and RFC 2426; spreadsheet I/O by read-excel-file and write-excel-file (MIT).

## Licence

MIT © 2026 Unstuck (https://unstuckfile.com)
