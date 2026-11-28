import hexagramData from "./data_hexagrams.json";

export interface Hexagram {
  num: number;
  name: string;
  unicode: string;
  upper: Trigram;
  lower: Trigram;
  binary: string;
  cuo_gua_num: number;
  zong_gua_num: number;
  hu_gua_num: number;
  guaci: string | null;
  tuanzhuan: string | null;
  daxiang: string | null;
  xugua: string | null;
  zagua: string | null;
  plain_language_zh?: string | null;
  authorities?: Record<string, string | null>;
  authorities_en?: Record<string, string | null>;
  yilin?: Record<string, YilinEntry>;
}

export interface Trigram {
  name: string;
  symbol: string;
  nature: string;
  element: string;
  attribute?: string;
  family?: string;
  direction_xiantian?: string;
  direction_houtian?: string;
}

export interface YilinEntry {
  verse?: string | null;
  note?: string | null;
  an?: string | null;
}

const HEXAGRAMS = hexagramData as Hexagram[];

const BINARY_TO_NUM: Map<string, number> = new Map(
  HEXAGRAMS.map((h) => [h.binary, h.num]),
);

export function hexagramByNum(num: number): Hexagram | undefined {
  return HEXAGRAMS.find((h) => h.num === num);
}

export function hexagramByBinary(binary: string): Hexagram | undefined {
  const num = BINARY_TO_NUM.get(binary);
  return num ? hexagramByNum(num) : undefined;
}

const DAMAGED_CLASSICAL_TEXT = /\[\s*\]|\uFFFD|[\uE000-\uF8FF]/u;

export function displayableClassicalText(value?: string | null): string | undefined {
  const text = value?.trim();
  if (!text || DAMAGED_CLASSICAL_TEXT.test(text)) return undefined;
  return text;
}

export function yilinEntry(primary: Hexagram, changing?: Hexagram): YilinEntry | undefined {
  if (!changing) return undefined;
  const raw = primary.yilin?.[`之${changing.name}`];
  const verse = displayableClassicalText(raw?.verse);
  if (!verse) return undefined;
  return {
    verse,
    note: displayableClassicalText(raw?.note),
    an: displayableClassicalText(raw?.an),
  };
}

export function displayableYilinEntries(primary: Hexagram): Record<string, YilinEntry> | undefined {
  const entries = Object.entries(primary.yilin ?? {}).flatMap(([key, raw]) => {
    const verse = displayableClassicalText(raw?.verse);
    if (!verse) return [];
    return [[key, {
      verse,
      note: displayableClassicalText(raw?.note),
      an: displayableClassicalText(raw?.an),
    }] as const];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export interface CastResult {
  method: "coins" | "yarrow" | "random";
  // Lines from bottom (1) to top (6). Values are I-Ching numbers 6,7,8,9.
  // 6=old yin (changing→yang), 7=young yang, 8=young yin, 9=old yang (changing→yin)
  lines: number[];
  moving: number[]; // 1-based positions of changing lines
  hexagram: Hexagram;
  changing_hexagram?: Hexagram; // present iff moving.length > 0
}

// Deterministic PRNG seeded by a 32-bit integer (mulberry32)
function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable 32-bit hash of a string (FNV-1a)
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number | string | undefined): () => number {
  if (seed === undefined) return Math.random;
  const n = typeof seed === "string" ? hashStr(seed) : seed >>> 0;
  return mulberry32(n);
}

// Coin toss: each coin heads=3 tails=2 — sum 3 coins → 6,7,8,9
function castLineCoins(rng: () => number): number {
  let sum = 0;
  for (let i = 0; i < 3; i++) sum += rng() < 0.5 ? 2 : 3;
  return sum;
}

// Yarrow stalk method probabilities: 6: 1/16, 7: 5/16, 8: 7/16, 9: 3/16
function castLineYarrow(rng: () => number): number {
  const r = rng();
  if (r < 1 / 16) return 6;
  if (r < 1 / 16 + 5 / 16) return 7;
  if (r < 1 / 16 + 5 / 16 + 7 / 16) return 8;
  return 9;
}

export function castHexagram(
  method: "coins" | "yarrow" | "random" = "coins",
  seed?: number | string,
): CastResult {
  const rng = makeRng(seed);

  if (method === "random") {
    const num = 1 + Math.floor(rng() * 64);
    const h = hexagramByNum(num)!;
    return { method, lines: [7, 7, 7, 7, 7, 7], moving: [], hexagram: h };
  }

  const cast = method === "yarrow" ? castLineYarrow : castLineCoins;
  const lines: number[] = [];
  for (let i = 0; i < 6; i++) lines.push(cast(rng));

  // hexagrams.json binary is top→bottom (index 0 = top line).
  // Our `lines` array is bottom→top per tradition, so reverse before encoding.
  const topToBottom = [...lines].reverse();
  const primaryBinary = topToBottom
    .map((v) => (v === 7 || v === 9 ? "1" : "0"))
    .join("");
  const changingBinary = topToBottom
    .map((v) => {
      if (v === 9) return "0";
      if (v === 6) return "1";
      return v === 7 ? "1" : "0";
    })
    .join("");

  const primary = hexagramByBinary(primaryBinary);
  if (!primary) throw new Error(`No hexagram for binary ${primaryBinary}`);

  const moving: number[] = [];
  for (let i = 0; i < 6; i++) {
    if (lines[i] === 6 || lines[i] === 9) moving.push(i + 1);
  }

  let changing: Hexagram | undefined;
  if (moving.length > 0) {
    changing = hexagramByBinary(changingBinary);
  }

  return {
    method,
    lines,
    moving,
    hexagram: primary,
    changing_hexagram: changing,
  };
}

// Trim a hexagram for compact lookup responses (drop long authorities text).
export function compactHexagram(h: Hexagram): Record<string, unknown> {
  return {
    num: h.num,
    name: h.name,
    unicode: h.unicode,
    upper: h.upper,
    lower: h.lower,
    binary: h.binary,
    cuo_gua_num: h.cuo_gua_num,
    zong_gua_num: h.zong_gua_num,
    hu_gua_num: h.hu_gua_num,
    guaci: h.guaci,
    tuanzhuan: h.tuanzhuan,
    daxiang: h.daxiang,
    xugua: h.xugua,
    zagua: h.zagua,
  };
}
