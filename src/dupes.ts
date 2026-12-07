// Possible duplicate contacts: the same phone number (last 9 digits), the same email,
// or the same full name.

import type { Contact } from "./vcard";

export type MatchKey = "phone" | "email" | "name";
export const ALL_KEYS: MatchKey[] = ["phone", "email", "name"];

/** Digits of a number, last 9 (so +1 555-0142 and (555) 0142 match); null if too short. */
export function phoneKey(v: string): string | null {
  const d = v.replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-9) : null;
}

export const emailKey = (v: string) => v.trim().toLowerCase();

export function nameKey(c: Contact): string | null {
  const name = c.fullName.trim().toLowerCase().replace(/\s+/g, " ");
  return name.length > 2 ? name : null;
}

/** Groups of contacts (indexes, ascending) that share one of the chosen keys. Contacts are
 *  joined transitively: A–B by phone and B–C by email put A, B and C in one group. */
export function duplicateSets(contacts: Contact[], keys: MatchKey[] = ALL_KEYS): number[][] {
  const keyOwner = new Map<string, number>();
  const parent = contacts.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    while (parent[i] !== r) {
      const next = parent[i];
      parent[i] = r;
      i = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  contacts.forEach((c, i) => {
    const ks: string[] = [];
    if (keys.includes("phone"))
      for (const p of c.phones) {
        const k = phoneKey(p.value);
        if (k) ks.push(`p:${k}`);
      }
    if (keys.includes("email")) for (const e of c.emails) if (e.value.trim()) ks.push(`e:${emailKey(e.value)}`);
    const n = keys.includes("name") ? nameKey(c) : null;
    if (n) ks.push(`n:${n}`);
    for (const k of ks) {
      const owner = keyOwner.get(k);
      if (owner === undefined) keyOwner.set(k, i);
      else union(owner, i);
    }
  });
  const groups = new Map<number, number[]>();
  contacts.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });
  return [...groups.values()].filter((g) => g.length > 1).sort((a, b) => a[0] - b[0]);
}

/** For each contact in a duplicate group, the index of its group's first member. */
export function duplicateGroups(contacts: Contact[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const g of duplicateSets(contacts)) for (const i of g) out.set(i, g[0]);
  return out;
}
