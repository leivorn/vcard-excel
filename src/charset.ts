// Character sets for contact files. vCard 2.1 names its charset per line (CHARSET=…);
// old phones and Windows apps write Shift_JIS, GBK, Big5, EUC-KR or Windows-1252 without
// saying so. Everything is decoded with the browser's own TextDecoder.

const ALIASES: Record<string, string> = {
  utf8: "utf-8",
  cp932: "shift_jis",
  "shift-jis": "shift_jis",
  "x-sjis": "shift_jis",
  sjis: "shift_jis",
  cp936: "gbk",
  "euc-cn": "gbk",
  gb2312: "gbk",
  cp949: "euc-kr",
  uhc: "euc-kr",
  "ks_c_5601": "euc-kr",
  cp950: "big5",
  "big-5": "big5",
  latin1: "windows-1252",
  "latin-1": "windows-1252",
  ascii: "windows-1252",
  "us-ascii": "windows-1252",
};

const known = new Map<string, string | null>();

/** A charset label → the name TextDecoder uses for it ("SJIS" → "shift_jis"), or null
 *  when the browser has no decoder for it. */
export function normCharset(label: string | null | undefined): string | null {
  if (!label) return null;
  const key = label.trim().toLowerCase().replace(/^"|"$/g, "");
  if (!key) return null;
  if (known.has(key)) return known.get(key)!;
  let out: string | null = null;
  try {
    out = new TextDecoder(ALIASES[key] ?? key).encoding;
  } catch {
    out = null;
  }
  known.set(key, out);
  return out;
}

/** Charsets with one byte per character, where text that is valid UTF-8 with accents is
 *  almost certainly UTF-8 mislabelled (the cause of "MÃ¼ller"). */
export const isSingleByte = (cs: string) => /^(windows-125\d|iso-8859-\d+|koi8-[ru]|macintosh|ibm866)$/.test(cs);

/** Strict UTF-8, or null when the bytes aren't UTF-8. */
export function tryUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const decoders = new Map<string, TextDecoder>();
export function decodeAs(bytes: Uint8Array, charset: string): string {
  let d = decoders.get(charset);
  if (!d) {
    try {
      d = new TextDecoder(charset);
    } catch {
      d = new TextDecoder("windows-1252");
    }
    decoders.set(charset, d);
  }
  return d.decode(bytes);
}

const hasHigh = (s: string) => /[^\x00-\x7f]/.test(s);

/**
 * One value's bytes → text. A declared charset wins, except that a value declared as a
 * Latin charset but written in valid UTF-8 is read as UTF-8, and a value declared UTF-8
 * that isn't falls back to `fallback`. Without a declaration: UTF-8 when the file is
 * UTF-8 (or the fallback is a Latin charset and the value is valid UTF-8), else `fallback`.
 */
export function decodeValue(bytes: Uint8Array, declared: string | null, fallback: string): string {
  const cs = normCharset(declared);
  const utf8 = tryUtf8(bytes);
  if (cs) {
    if (cs === "utf-8") return utf8 ?? decodeAs(bytes, fallback === "utf-8" ? "windows-1252" : fallback);
    if (utf8 !== null && isSingleByte(cs) && hasHigh(utf8)) return utf8;
    return decodeAs(bytes, cs);
  }
  if (fallback === "utf-8") return utf8 ?? decodeAs(bytes, "windows-1252");
  if (utf8 !== null && isSingleByte(fallback)) return utf8;
  return decodeAs(bytes, fallback);
}

// ---------------------------------------------------------------- guessing

// Very common characters in names and everyday text for each script. Text decoded with
// the wrong double-byte charset turns into rare characters, so the share of common ones
// tells the charsets apart.
const COMMON: Record<string, string> = {
  gbk:
    "的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都然没日于起还发成事只作当想看文无开手十用主行方又如前所本见经头面公同三已老从动两长知民样现分将外但身些与高意进把法此实回二理美点月明其种声全工己话儿者向情部正名定女问力机给等几很业最间新什打便位因重被走电四第门相次东政海口使教西再平真听世气信北少关并内加化由却代军产入先山五太水万市眼体别处总才场师书比住员九笑性通目华报立马命张活难神数件安表原车白应路期叫死常提感金何更反合放做系计或司利受光王果亲界及今京务制解各任至清物台象记边共风战干接它许八特觉望直服毛林题建南度统色字请交爱让认算论百吃义科怎元社术结六功指思非流每青管夫连远资队跟带花快条院变联言权往展该领传近留红治决周保达办运武半候七必城父强步完革深区即求品士转量空甚众技轻程告江语英基派满式李息写呢识极令黄德收脸钱党倒未持取设始版双历越史商千片容研像找友孩站广改议形委早房音火际则首单据导影失拿网香似斯专石若兵弟谁校读志飞观争究包组造落视济喜离虽坏兴切希阿刘陈杨赵吴徐孙胡朱郭罗梁宋郑谢韩唐冯董萧曹袁邓傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜戴夏钟汪田姜范方姚谭廖邹熊陆郝孔崔康邱秦顾侯邵孟龙段雷汤尹黎易乔贺赖龚伟芳娜敏静丽强磊洋艳勇杰娟涛超秀霞平刚桂英华玉兰红梅辉鹏宇晨浩",
  big5:
    "的一是不了人我在有他這中大來上國個到說們為子和你地出道也時年得就那要下以生會自著去之過家學對可她裡後小麼心多天而能好都然沒日於起還發成事只作當想看文無開手十用主行方又如前所本見經頭面公同三已老從動兩長知民樣現分將外但身些與高意進把法此實回二理美點月明其種聲全工己話兒者向情部正名定女問力機給等幾很業最間新什打便位因重被走電四第門相次東政海口使教西再平真聽世氣信北少關並內加化由卻代軍產入先山五太水萬市眼體別處總才場師書比住員九笑性通目華報立馬命張活難神數件安表原車白應路期叫死常提感金何更反合放做系計或司利受光王果親界及今京務制解各任至清物台臺象記邊共風戰接它許八特覺望直服毛林題建南度統色字請交愛讓認算論百吃義科怎元社術結六功指思非流每青管夫連遠資隊跟帶花快條院變聯言權往展該領傳近留紅治決周保達辦運武半候七必城父強步完革深區即求品士轉量空甚眾技輕程告江語英基派滿式李息寫呢識極令黃德收臉錢黨陳吳劉蔡楊許鄭謝洪邱曾廖賴徐葉蘇莊呂蕭羅潘簡朱鍾彭游詹胡施沈余盧梁趙顏柯翁魏孫戴范宋鄧杜傅侯曹薛丁卓馬阮董唐溫藍蔣古紀姚連馮歐湯康姜汪鄒尤巫鐘黎涂龔嚴韓袁童陸夏柳志明俊傑偉豪宏怡君婷雅惠芬淑美玲珍慧",
  shift_jis:
    "佐藤鈴木高橋田中伊渡辺山本村小林加吉佐々口松井上森池石川下島岡長谷後近遠青坂斉福太西野三浦原竹内野子郎一美花和雄夫健大真由香明博之正幸恵直樹智也裕人彦秀実千代文春秋京都大阪東府県市区町丁目番地号会社株式有限電話携帯日本人年月日時分円入出生事業部課長",
  "euc-kr":
    "김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민나진지엄채원천방공현함변염여추도소석선설마길연위표명기반라왕금옥육인맹제모탁국어은편용예경봉사부가복태목형계피두감음빈동온호범좌팽승간상시갈단견당화창옹순빙종풍등다는의에을를요니습영수혜희숙자미철재준아회님씨대학교시구동로번길층호",
};
const SETS = Object.fromEntries(Object.entries(COMMON).map(([k, v]) => [k, new Set(v)]));

function score(text: string, cs: string): number {
  let high = 0;
  let good = 0;
  const set = SETS[cs];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) continue;
    high++;
    if (cs === "windows-1252") {
      // Accented letters in Western names stand alone between plain letters; the bytes of a
      // double-byte charset read as Windows-1252 come in runs.
      const prev = text.charCodeAt(i - 1);
      const next = text.charCodeAt(i + 1);
      const letter = (c >= 0xc0 && c <= 0xff && c !== 0xd7 && c !== 0xf7) || c === 0x8a || c === 0x9a || c === 0x8e || c === 0x9e || c === 0x8c || c === 0x9c;
      if (letter && !(prev >= 0x80) && !(next >= 0x80)) good++;
      else if (letter) good += 0.4;
    } else if (cs === "shift_jis" && ((c >= 0x3041 && c <= 0x3096) || (c >= 0x30a1 && c <= 0x30fa))) good++;
    else if (set?.has(text[i])) good++;
  }
  return high ? good / high : 0;
}

export const LEGACY_CHARSETS = ["windows-1252", "shift_jis", "gbk", "big5", "euc-kr"] as const;

/** For bytes that aren't UTF-8: the most likely legacy charset. Looks at up to 256 KB. */
export function guessCharset(bytes: Uint8Array): string {
  const sample = bytes.length > 262144 ? bytes.subarray(0, 262144) : bytes;
  let best = "windows-1252";
  let bestScore = -1;
  for (const cs of LEGACY_CHARSETS) {
    let text: string;
    try {
      // A cut-off sample may end mid-character; only the double-byte charsets care.
      text = new TextDecoder(cs, { fatal: true }).decode(cs === "windows-1252" ? sample : trimTail(sample));
    } catch {
      continue;
    }
    const s = score(text, cs) + (cs === "windows-1252" ? 0.05 : 0);
    if (s > bestScore) [best, bestScore] = [cs, s];
  }
  return best;
}

const trimTail = (b: Uint8Array) => {
  let end = b.length;
  while (end > 0 && b[end - 1] >= 0x80 && b.length - end < 3) end--;
  return b.subarray(0, end);
};

export const CHARSET_LABEL: Record<string, string> = {
  "utf-8": "UTF-8",
  "windows-1252": "Western (Windows-1252)",
  shift_jis: "Japanese (Shift_JIS)",
  gbk: "Chinese Simplified (GBK)",
  gb18030: "Chinese Simplified (GB18030)",
  big5: "Chinese Traditional (Big5)",
  "euc-kr": "Korean (EUC-KR)",
  "euc-jp": "Japanese (EUC-JP)",
  "windows-1251": "Cyrillic (Windows-1251)",
  "windows-1250": "Central European (Windows-1250)",
  "iso-8859-2": "Central European (ISO-8859-2)",
  "utf-16le": "UTF-16",
  "utf-16be": "UTF-16 (big-endian)",
};

/** The charsets offered in the "Names look wrong?" picker. */
export const PICKABLE = ["utf-8", "windows-1252", "windows-1250", "windows-1251", "shift_jis", "euc-jp", "gbk", "gb18030", "big5", "euc-kr"];
