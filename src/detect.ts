// vCard detection, free of the parser so every page can load it.

export function looksLikeVcf(head: Uint8Array) {
  let start = 0;
  let utf16 = false;
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) start = 3;
  else if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) {
    start = 2;
    utf16 = true;
  }
  let s = "";
  for (let i = start; i < Math.min(head.length, start + 160); i += utf16 ? 2 : 1) {
    const c = utf16 ? (head[0] === 0xff ? head[i] : head[i + 1]) : head[i];
    s += String.fromCharCode(c);
  }
  return /^\s*BEGIN:VCARD/i.test(s);
}
