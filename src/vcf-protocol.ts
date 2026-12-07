import type { Contact } from "./vcard";

export type ToVcfWorker = { files: { name: string; bytes: ArrayBuffer }[]; charset?: string };

export type FromVcfWorker =
  | { type: "progress"; contacts: number; file: string }
  | { type: "done"; contacts: Contact[]; charsets: { name: string; charset: string; guessed: boolean }[] }
  | { type: "error"; message: string };
