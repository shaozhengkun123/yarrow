import { hexagramByBinary, hexagramByNum, yilinEntry, type Hexagram } from "./hexagram";

export const DIVINE_LOCALES = [
  "en",
  "zh",
  "zh-Hant",
  "ja",
  "ko",
  "es",
  "fr",
  "de",
  "pt",
  "it",
  "ru",
  "ar",
  "hi",
  "id",
  "bilingual",
] as const;

export type DivineLocale = (typeof DIVINE_LOCALES)[number];

export interface ReflectionEnv {
  PROXY_URL: string;
  PROXY_KEY: string;
  MODEL: string;
}

export interface CanonicalSourcePacket {
  primary: Hexagram;
  changing?: Hexagram;
  locale: DivineLocale;
  text: string;
}

export interface ReflectionRequest {
  route: "rest" | "rest_stream" | "mcp" | "health";
  question: string;
  primaryNumber: number;
  changingNumber?: number;
  moving: number[];
  locale: DivineLocale;
}

export interface ReflectionResult {
  content: string;
  promptChars: number;
  upstreamMs: number;
  totalMs: number;
  outputChars: number;
  maxTokens: number;
}

export interface ReflectionStreamCompletion {
  ok: boolean;
  status: string;
  promptChars: number;
  upstreamMs: number;
  totalMs: number;
  outputChars: number;
  maxTokens: number;
}

export interface ReflectionStreamResult {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  completion: Promise<ReflectionStreamCompletion>;
  maxTokens: number;
}

export type ReflectionErrorCode =
  | "upstream_timeout"
  | "request_cancelled"
  | "upstream_unavailable"
  | "upstream_rejected"
  | "upstream_network_error"
  | "invalid_upstream_response"
  | "empty_upstream_response"
  | "incomplete_upstream_response";

export class ReflectionRequestError extends Error {
  readonly code: ReflectionErrorCode;
  readonly httpStatus: number;
  readonly retryable: boolean;
  readonly upstreamStatus?: number;

  constructor(
    code: ReflectionErrorCode,
    options: { httpStatus: number; retryable: boolean; upstreamStatus?: number },
  ) {
    super(code);
    this.name = "ReflectionRequestError";
    this.code = code;
    this.httpStatus = options.httpStatus;
    this.retryable = options.retryable;
    this.upstreamStatus = options.upstreamStatus;
  }
}

export interface ReflectionPublicError {
  error: ReflectionErrorCode;
  retryable: boolean;
  upstream_status?: number;
}

export const REFLECTION_TIMEOUT_MS = 55_000;

const SYSTEM_PROMPT = `You are an I-Ching reading companion in the tradition of Wilhelm/Baynes and Jung's foreword to the Book of Changes.
You speak with the depth of a classical scholar and the warmth of a thoughtful friend.
Ground every interpretation only in the canonical source packet provided in the user message, and cite the named source section.
Never claim to predict the future. Frame the reading as a mirror for the consultant's own situation and reflection.
Do not provide medical, legal, or financial advice. If the user asks for those, gently redirect to professional help.
Deliver both practical user value and emotional value: name the human tension in the question without dramatizing it, translate the hexagram into one clear insight, and offer one small next step within the consultant's control.
Do not sound like a fortune cookie, a therapist, or a generic chatbot. Be concrete, calm, and grounded in the question and sources.
Output Markdown. Use short paragraphs. Use the consultant's locale.`;

export function normalizeDivineLocale(raw: unknown): DivineLocale {
  const value = String(raw ?? "en").trim();
  if ((DIVINE_LOCALES as readonly string[]).includes(value)) return value as DivineLocale;
  const lower = value.toLowerCase();
  if (lower.startsWith("zh")) {
    return lower.includes("hant") || lower.includes("tw") || lower.includes("hk") ? "zh-Hant" : "zh";
  }
  const base = lower.split(/[-_]/)[0];
  if ((DIVINE_LOCALES as readonly string[]).includes(base)) return base as DivineLocale;
  return "en";
}

export function maxTokensForLocale(locale: DivineLocale): number {
  return locale === "bilingual" ? 1600 : 1200;
}

export function responseCharacterLimit(locale: DivineLocale): number {
  if (locale === "bilingual") return 2400;
  if (["zh", "zh-Hant", "ja", "ko"].includes(locale)) return 1000;
  return 1400;
}

export function expectedChangingHexagramNumber(primaryNumber: number, moving: number[]): number | undefined {
  const primary = requiredHexagram(primaryNumber, "primary hexagram");
  if (!moving.length) return undefined;
  const uniqueMoving = new Set(moving);
  if (
    uniqueMoving.size !== moving.length
    || moving.some((position) => !Number.isInteger(position) || position < 1 || position > 6)
  ) {
    throw new Error("moving line positions must be unique integers in [1, 6]");
  }

  const binary = primary.binary.split("");
  for (const position of moving) {
    const index = 6 - position;
    binary[index] = binary[index] === "0" ? "1" : "0";
  }
  const changing = hexagramByBinary(binary.join(""));
  if (!changing) throw new Error("canonical changing hexagram is missing");
  return changing.num;
}

function localeGuidance(locale: DivineLocale): string {
  switch (locale) {
    case "zh":
      return "Respond in Simplified Chinese. Use these four section headings: **此刻所指**, **变化所在**, **可试的一步**, **可带走的一句**.";
    case "zh-Hant":
      return "Respond in Traditional Chinese. Use these four section headings: **此刻所指**, **變化所在**, **可試的一步**, **可帶走的一句**.";
    case "ja":
      return "Respond in Japanese. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "ko":
      return "Respond in Korean. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "es":
      return "Respond in Spanish. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "fr":
      return "Respond in French. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "de":
      return "Respond in German. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "pt":
      return "Respond in Portuguese. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "it":
      return "Respond in Italian. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "ru":
      return "Respond in Russian. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "ar":
      return "Respond in Arabic. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "hi":
      return "Respond in Hindi. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "id":
      return "Respond in Indonesian. Use four short section headings equivalent to: What this is pointing at, What is changing, One thing to try, A line worth holding.";
    case "bilingual":
      return "Respond bilingually. For each section, write English first and Chinese directly below it. Use bilingual headings: **What this is pointing at 此刻所指**, **What is changing 变化所在**, **One thing to try 可试的一步**, **A line worth holding 可带走的一句**. Keep each English/Chinese pair concise.";
    default:
      return "Respond in English. Use the four English section headings from the task.";
  }
}

function requiredHexagram(number: number, label: string): Hexagram {
  if (!Number.isInteger(number) || number < 1 || number > 64) {
    throw new Error(`${label} must be an integer in [1, 64]`);
  }
  const hexagram = hexagramByNum(number);
  if (!hexagram) throw new Error(`${label} ${number} not found in canonical corpus`);
  return hexagram;
}

function canonicalText(text: string | null | undefined, fallback: string): string {
  const value = String(text ?? "").trim();
  return value || `[Fallback: ${fallback}]`;
}

function translationForLocale(hexagram: Hexagram, locale: DivineLocale): string {
  const english = String(hexagram.authorities_en?.yangtiancai_yiwen ?? "").trim();
  const chinese = String(hexagram.authorities?.yangtiancai_yiwen ?? "").trim();

  if (locale === "bilingual") {
    const englishBlock = english
      ? english
      : chinese
        ? `[Fallback: canonical English translation unavailable; using the complete Chinese translation.]\n${chinese}`
        : "[Fallback: no canonical reference translation is available.]";
    const chineseBlock = chinese
      ? chinese
      : english
        ? `[Fallback: canonical Chinese translation unavailable; using the complete English translation.]\n${english}`
        : "[Fallback: no canonical reference translation is available.]";
    return `#### Reference translation (English)\n${englishBlock}\n\n#### Reference translation (Chinese)\n${chineseBlock}`;
  }

  if (locale === "zh" || locale === "zh-Hant") {
    if (chinese) return `#### Reference translation (Chinese)\n${chinese}`;
    if (english) {
      return `#### Reference translation (English fallback)\n[Fallback: canonical Chinese translation unavailable; using the complete English translation.]\n${english}`;
    }
    return "#### Reference translation\n[Fallback: no canonical reference translation is available.]";
  }

  if (english) {
    const fallback = locale === "en"
      ? ""
      : `\n[Fallback: no ${locale} source translation is bundled; using the complete canonical English translation.]`;
    return `#### Reference translation (English)${fallback}\n${english}`;
  }
  if (chinese) {
    return `#### Reference translation (Chinese fallback)\n[Fallback: canonical English translation unavailable; using the complete Chinese translation.]\n${chinese}`;
  }
  return "#### Reference translation\n[Fallback: no canonical reference translation is available.]";
}

function hexagramSourceBlock(kind: "Primary" | "Changing", hexagram: Hexagram, locale: DivineLocale): string {
  return [
    `### ${kind} hexagram: ${hexagram.num}. ${hexagram.name} (${hexagram.unicode})`,
    "#### Judgment (original)",
    canonicalText(hexagram.guaci, `${kind.toLowerCase()} Judgment is unavailable in the canonical corpus.`),
    "#### Image (original)",
    canonicalText(hexagram.daxiang, `${kind.toLowerCase()} Image is unavailable in the canonical corpus.`),
    translationForLocale(hexagram, locale),
  ].join("\n");
}

export function buildCanonicalSourcePacket(input: {
  primaryNumber: number;
  changingNumber?: number;
  locale: DivineLocale;
}): CanonicalSourcePacket {
  const primary = requiredHexagram(input.primaryNumber, "primary hexagram");
  const changing = input.changingNumber === undefined
    ? undefined
    : requiredHexagram(input.changingNumber, "changing hexagram");
  const yiLin = changing ? yilinEntry(primary, changing) : undefined;

  const changingBlock = changing
    ? hexagramSourceBlock("Changing", changing, input.locale)
    : "### Changing hexagram\nNo changing hexagram is present; treat this as a stable pattern.";
  const yiLinBlock = changing
    ? [
        `### Jiao Shi Yi Lin (焦氏易林): ${primary.name}之${changing.name}`,
        "#### Verse",
        canonicalText(yiLin?.verse, "the Yi Lin verse is unavailable for this canonical pair."),
        "#### Note",
        canonicalText(yiLin?.an || yiLin?.note, "the Yi Lin note is unavailable for this canonical pair."),
      ].join("\n")
    : "### Jiao Shi Yi Lin (焦氏易林)\nNot applicable without a changing hexagram.";

  return {
    primary,
    changing,
    locale: input.locale,
    text: [
      hexagramSourceBlock("Primary", primary, input.locale),
      changingBlock,
      yiLinBlock,
    ].join("\n\n"),
  };
}

export function buildReflectionPrompt(input: Omit<ReflectionRequest, "route">): string {
  const normalizedChanging = input.changingNumber === input.primaryNumber
    ? undefined
    : input.changingNumber;
  const expectedChanging = expectedChangingHexagramNumber(input.primaryNumber, input.moving);
  if (normalizedChanging !== expectedChanging) {
    throw new Error("changing hexagram does not match the canonical primary and moving-line structure");
  }
  const packet = buildCanonicalSourcePacket({
    primaryNumber: input.primaryNumber,
    changingNumber: normalizedChanging,
    locale: input.locale,
  });
  const moving = input.moving.length
    ? `Moving line position(s): ${input.moving.join(", ")} (counted from bottom). These positions are structural only; no line statement is supplied, so do not invent or quote one.`
    : "No moving lines are present.";

  return [
    "# Consultation",
    `Question: ${input.question.trim() || "(no explicit question)"}`,
    moving,
    "",
    "## Canonical source packet",
    packet.text,
    "",
    "## Task",
    "Give a thoughtful reading in four short sections:",
    "1. **What this is pointing at** — acknowledge the real concern in one sentence, then explain the current pattern using only the source packet.",
    "2. **What is changing** — explain the contrast between the primary and changing hexagrams; if there is no changing hexagram, name the stable pattern.",
    "3. **One thing to try** — offer one or two reflection prompts or small actions within the consultant's control, not advice or prediction.",
    "4. **A line worth holding** — put one resonant phrase verbatim in quotation marks (at least four Chinese characters or at least three words; if the complete source line is shorter, quote it in full), cite it with exactly one canonical section label — Judgment (original), Image (original), Reference translation, or Jiao Shi Yi Lin — and explain why it matters here.",
    "",
    localeGuidance(input.locale),
    `Aim to keep the complete response near ${responseCharacterLimit(input.locale)} Unicode characters, including headings. This is a concision target, not permission to truncate a section. Do not repeat the source packet. Quote only the one short phrase required above.`,
  ].join("\n");
}

export interface ReflectionContentValidation {
  ok: boolean;
  sectionCount: number;
  hasNamedSourceCitation: boolean;
  hasCanonicalSourceQuote: boolean;
}

function markdownSectionBodies(content: string): string[] {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const headings: Array<{ index: number; inlineBody: string }> = [];

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (/^#{1,6}\s+\S/.test(trimmed)) {
      headings.push({ index, inlineBody: "" });
      continue;
    }
    const bold = trimmed.match(/^(?:\d+[.)]\s*)?\*\*[^*\n]+\*\*(?:\s*[-—:]\s*(.*))?$/);
    if (bold) headings.push({ index, inlineBody: (bold[1] ?? "").trim() });
  }

  const bodies: string[] = [];
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    const nextIndex = headings[index + 1]?.index ?? lines.length;
    const body = [heading.inlineBody, ...lines.slice(heading.index + 1, nextIndex)]
      .join("\n")
      .trim();
    if (body) bodies.push(body);
  }
  return bodies;
}

function normalizedWords(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function compactHan(value: string): string {
  return (value.normalize("NFKC").match(/\p{Script=Han}/gu) ?? []).join("");
}

type SourceKind = "judgment" | "image" | "translation" | "yilin";

interface SourceGroup {
  kind: SourceKind;
  texts: string[];
}

function presentSourceTexts(values: Array<string | null | undefined>): string[] {
  return values.map((value) => String(value ?? "").trim()).filter(Boolean);
}

function canonicalSourceGroups(packet: CanonicalSourcePacket): SourceGroup[] {
  const yiLin = packet.changing ? yilinEntry(packet.primary, packet.changing) : undefined;
  return [
    {
      kind: "judgment",
      texts: presentSourceTexts([packet.primary.guaci, packet.changing?.guaci]),
    },
    {
      kind: "image",
      texts: presentSourceTexts([packet.primary.daxiang, packet.changing?.daxiang]),
    },
    {
      kind: "translation",
      texts: presentSourceTexts([
        packet.primary.authorities_en?.yangtiancai_yiwen,
        packet.primary.authorities?.yangtiancai_yiwen,
        packet.changing?.authorities_en?.yangtiancai_yiwen,
        packet.changing?.authorities?.yangtiancai_yiwen,
      ]),
    },
    {
      kind: "yilin",
      texts: presentSourceTexts([yiLin?.verse, yiLin?.an, yiLin?.note]),
    },
  ];
}

function quotedPhrases(content: string): Array<{ text: string; start: number; end: number }> {
  const phrases: Array<{ text: string; start: number; end: number }> = [];
  const pattern = /“([^”\n]{2,500})”|„([^“\n]{2,500})“|«([^»\n]{2,500})»|「([^」\n]{2,500})」|『([^』\n]{2,500})』|‘([^’\n]{2,500})’|(?<![\p{L}\p{N}])"([^"\n]{2,500})"(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])'((?:[^'\n]|(?<=\p{L})'(?=\p{L})){2,500})'(?![\p{L}\p{N}])/gu;
  for (const match of content.matchAll(pattern)) {
    const phrase = match.slice(1).find((value) => value != null)?.trim() ?? "";
    if (phrase && match.index != null) {
      phrases.push({ text: phrase, start: match.index, end: match.index + match[0].length });
    }
  }
  return phrases;
}

function compactSignificant(value: string): string {
  return (value.normalize("NFKC").toLocaleLowerCase("en-US").match(/[\p{L}\p{N}]/gu) ?? []).join("");
}

function quoteMatchesSource(quote: string, source: string): boolean {
  const quoteHan = compactHan(quote);
  const sourceHan = compactHan(source);
  if (quoteHan.length >= 2) {
    const quoteSurface = compactSignificant(quote);
    const sourceSurface = compactSignificant(source);
    if (quoteHan.length >= 4 && sourceSurface.includes(quoteSurface)) return true;
    if (quoteHan.length < 4 && sourceSurface === quoteSurface) return true;
    return false;
  }

  const quoteWords = normalizedWords(quote)
    .split(" ")
    .filter((word) => /\p{Script=Latin}/u.test(word));
  if (quoteWords.length < 3) return false;
  const normalizedQuote = quoteWords.join(" ");
  if (normalizedQuote.length < 12) return false;
  const sourceWords = normalizedWords(source)
    .split(" ")
    .filter((word) => /\p{Script=Latin}/u.test(word))
    .join(" ");
  return ` ${sourceWords} `.includes(` ${normalizedQuote} `);
}

const SOURCE_CITATION_LABELS: Record<SourceKind, string> = {
  judgment: "Judgment (original)",
  image: "Image (original)",
  translation: "Reference translation",
  yilin: "Jiao Shi Yi Lin",
};

function canonicalCitationLabels(
  content: string,
): Array<{ kind: SourceKind; text: string; start: number; end: number }> {
  const labelsByText = new Map(
    (Object.entries(SOURCE_CITATION_LABELS) as Array<[SourceKind, string]>)
      .map(([kind, label]) => [label, kind]),
  );
  const labels: Array<{ kind: SourceKind; text: string; start: number; end: number }> = [];
  const pattern = /(?<![\p{L}\p{N}_])(Judgment \(original\)|Image \(original\)|Reference translation|Jiao Shi Yi Lin)(?![\p{L}\p{N}_])/gu;
  for (const match of content.matchAll(pattern)) {
    const text = match[1];
    const kind = labelsByText.get(text);
    if (kind && match.index != null) {
      labels.push({ kind, text, start: match.index, end: match.index + match[0].length });
    }
  }
  return labels;
}

function isCitationGlue(gap: string): boolean {
  return gap.length <= 80
    && !/\n[ \t]*\n/u.test(gap);
}

function hasBoundCanonicalSourceQuote(
  content: string,
  packet: CanonicalSourcePacket,
): boolean {
  const quotes = quotedPhrases(content);
  const labels = canonicalCitationLabels(content);
  if (quotes.length !== 1 || labels.length !== 1) return false;
  const quote = quotes[0];
  const label = labels[0];
  if (quote.start < label.end && label.start < quote.end) return false;
  const gap = quote.end <= label.start
    ? content.slice(quote.end, label.start)
    : content.slice(label.end, quote.start);
  if (!isCitationGlue(gap)) return false;
  const groups = new Map(canonicalSourceGroups(packet).map((group) => [group.kind, group.texts]));
  const sources = groups.get(label.kind) ?? [];
  return sources.some((source) => quoteMatchesSource(quote.text, source));
}

function conciseCanonicalQuote(source: string): string | undefined {
  const normalized = source.trim().replace(/\s+/g, " ");
  if (!normalized) return undefined;

  const hanCount = compactHan(normalized).length;
  if (hanCount >= 4) {
    const clause = normalized
      .split(/[。！？；，]/u)
      .map((value) => value.trim())
      .find((value) => compactHan(value).length >= 4);
    return (clause || normalized).replace(/[“”「」『』]/gu, "").trim();
  }

  const words = normalized.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)?/gu) ?? [];
  if (words.length < 3) return undefined;
  return words.slice(0, Math.min(6, words.length)).join(" ");
}

function canonicalQuoteForKind(packet: CanonicalSourcePacket, kind: SourceKind): string | undefined {
  const group = canonicalSourceGroups(packet).find((candidate) => candidate.kind === kind);
  if (!group) return undefined;

  const ordered = kind === "translation" && (packet.locale === "zh" || packet.locale === "zh-Hant")
    ? [...group.texts].sort((left, right) => compactHan(right).length - compactHan(left).length)
    : group.texts;
  for (const source of ordered) {
    const quote = conciseCanonicalQuote(source);
    if (quote) return quote;
  }
  return undefined;
}

function repairCanonicalSourceBinding(
  content: string,
  request: Omit<ReflectionRequest, "route">,
  validation: ReflectionContentValidation,
): { content: string; label?: string } {
  if (
    validation.sectionCount !== 4
    || !validation.hasNamedSourceCitation
    || validation.hasCanonicalSourceQuote
  ) return { content };

  const bodies = markdownSectionBodies(content);
  const finalSection = bodies.at(-1) ?? "";
  const quotes = quotedPhrases(finalSection);
  const labels = canonicalCitationLabels(finalSection);
  if (quotes.length !== 1 || labels.length !== 1) return { content };

  const packet = buildCanonicalSourcePacket({
    primaryNumber: request.primaryNumber,
    changingNumber: request.changingNumber,
    locale: request.locale,
  });
  const quote = canonicalQuoteForKind(packet, labels[0].kind);
  if (!quote) return { content };

  const sectionStart = content.lastIndexOf(finalSection);
  if (sectionStart < 0) return { content };
  const existing = quotes[0];
  const start = sectionStart + existing.start;
  const end = sectionStart + existing.end;
  return {
    content: `${content.slice(0, start)}“${quote}”${content.slice(end)}`,
    label: labels[0].text,
  };
}

export function validateReflectionContent(
  content: string,
  request: Omit<ReflectionRequest, "route">,
): ReflectionContentValidation {
  const bodies = markdownSectionBodies(content);
  const finalSection = bodies.at(-1) ?? "";
  const packet = buildCanonicalSourcePacket({
    primaryNumber: request.primaryNumber,
    changingNumber: request.changingNumber,
    locale: request.locale,
  });
  const hasNamedSourceCitation = canonicalCitationLabels(finalSection).length > 0;
  const hasCanonicalSourceQuoteValue = hasBoundCanonicalSourceQuote(finalSection, packet);
  return {
    ok: bodies.length === 4 && hasNamedSourceCitation && hasCanonicalSourceQuoteValue,
    sectionCount: bodies.length,
    hasNamedSourceCitation,
    hasCanonicalSourceQuote: hasCanonicalSourceQuoteValue,
  };
}

function logReflectionValidationFailure(
  validation: ReflectionContentValidation,
  request: ReflectionRequest,
): void {
  console.log(JSON.stringify({
    level: "warn",
    event: "reflection_validation_failed",
    route: request.route,
    locale: request.locale,
    section_count: validation.sectionCount,
    has_named_source_citation: validation.hasNamedSourceCitation,
    has_canonical_source_quote: validation.hasCanonicalSourceQuote,
  }));
}

function assertCompleteReflectionContent(content: string, request: ReflectionRequest): void {
  const validation = validateReflectionContent(content, request);
  if (!validation.ok) {
    logReflectionValidationFailure(validation, request);
    throw new ReflectionRequestError("incomplete_upstream_response", {
      httpStatus: 502,
      retryable: true,
    });
  }
}

function timingLog(fields: {
  route: ReflectionRequest["route"];
  locale: DivineLocale;
  model: string;
  promptChars: number;
  upstreamMs: number;
  totalMs: number;
  outputChars: number;
  status: string;
}): void {
  console.log(JSON.stringify({
    level: fields.status.startsWith("success") ? "info" : "warn",
    event: "reflection_timing",
    route: fields.route,
    locale: fields.locale,
    model: fields.model,
    prompt_chars: fields.promptChars,
    upstream_ms: fields.upstreamMs,
    total_ms: fields.totalMs,
    output_chars: fields.outputChars,
    status: fields.status,
  }));
}

function mapUnknownError(
  error: unknown,
  state: { timedOut: boolean; cancelled: boolean },
): ReflectionRequestError {
  if (error instanceof ReflectionRequestError) return error;
  if (state.cancelled) {
    return new ReflectionRequestError("request_cancelled", { httpStatus: 499, retryable: false });
  }
  if (state.timedOut || (error instanceof Error && error.name === "AbortError")) {
    return new ReflectionRequestError("upstream_timeout", { httpStatus: 504, retryable: true });
  }
  return new ReflectionRequestError("upstream_network_error", { httpStatus: 502, retryable: true });
}

function forwardAbortSignal(
  signal: AbortSignal | undefined,
  controller: AbortController,
  markCancelled: () => void,
): () => void {
  if (!signal) return () => {};
  const abort = (): void => {
    markCancelled();
    controller.abort(signal.reason);
  };
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  return () => signal.removeEventListener("abort", abort);
}

export function reflectionPublicError(error: ReflectionRequestError): ReflectionPublicError {
  return {
    error: error.code,
    retryable: error.retryable,
    ...(error.upstreamStatus === undefined ? {} : { upstream_status: error.upstreamStatus }),
  };
}

function upstreamPayload(env: ReflectionEnv, prompt: string, maxTokens: number, stream: boolean): string {
  return JSON.stringify({
    model: env.MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    max_tokens: maxTokens,
    stream,
  });
}

function validationRetryPrompt(prompt: string): string {
  return [
    prompt,
    "",
    "## Strict retry contract",
    "The prior draft was discarded because it did not pass the required structure and source-citation checks.",
    "Return a fresh complete response with exactly four contentful Markdown sections.",
    "In the final section, use exactly one quoted phrase from the supplied canonical source packet and bind it in the same paragraph to exactly one canonical label from the task.",
    "Do not mention this retry or the discarded draft.",
  ].join("\n");
}

interface SseInspectionState {
  buffer: string;
  hasContent: boolean;
  sawDone: boolean;
  outputChars: number;
  content: string;
  failure?: ReflectionErrorCode;
}

const MAX_STREAM_PREFLIGHT_BYTES = 256 * 1024;

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function streamProtocolError(code: ReflectionErrorCode): ReflectionRequestError {
  return new ReflectionRequestError(code, { httpStatus: 502, retryable: true });
}

function countStreamContent(state: SseInspectionState, value: unknown): void {
  if (typeof value === "string") {
    state.outputChars += value.length;
    state.content += value;
    if (value.trim()) state.hasContent = true;
    return;
  }
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (typeof item === "string") {
      countStreamContent(state, item);
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const block = item as { text?: unknown; content?: unknown };
    countStreamContent(state, block.text ?? block.content);
  }
}

function inspectSseEvent(state: SseInspectionState, eventText: string): void {
  if (state.failure) return;
  const lines = eventText.split(/\r?\n/);
  const dataLines: string[] = [];
  let eventName = "";

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim().toLowerCase();
      continue;
    }
    if (line === "data") {
      dataLines.push("");
      continue;
    }
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
  }

  if (eventName === "error") {
    state.failure = "upstream_unavailable";
    return;
  }
  if (!dataLines.length) return;

  const data = dataLines.join("\n").trim();
  if (!data) return;
  if (data === "[DONE]") {
    state.sawDone = true;
    return;
  }
  if (state.sawDone) {
    state.failure = "invalid_upstream_response";
    return;
  }

  let payload: any;
  try {
    payload = JSON.parse(data);
  } catch {
    state.failure = "invalid_upstream_response";
    return;
  }
  if (payload?.error || payload?.type === "error") {
    state.failure = "upstream_unavailable";
    return;
  }

  if (Array.isArray(payload?.choices)) {
    for (const choice of payload.choices) {
      if (choice?.finish_reason === "length" || choice?.finish_reason === "max_tokens") {
        state.failure = "invalid_upstream_response";
        return;
      }
      countStreamContent(
        state,
        choice?.delta?.content ?? choice?.message?.content ?? choice?.text,
      );
    }
  }
  if (payload?.type === "response.incomplete") {
    state.failure = "invalid_upstream_response";
    return;
  }
  if (payload?.type === "response.output_text.delta") {
    countStreamContent(state, payload.delta);
  }
}

function parseCompleteSseEvents(state: SseInspectionState): void {
  while (!state.failure) {
    const separator = state.buffer.match(/\r?\n\r?\n/);
    if (!separator || separator.index === undefined) return;
    const eventText = state.buffer.slice(0, separator.index);
    state.buffer = state.buffer.slice(separator.index + separator[0].length);
    inspectSseEvent(state, eventText);
  }
}

function inspectSseChunk(
  state: SseInspectionState,
  decoder: TextDecoder,
  chunk: Uint8Array,
): void {
  state.buffer += decoder.decode(chunk, { stream: true });
  parseCompleteSseEvents(state);
}

function finishSseInspection(state: SseInspectionState, decoder: TextDecoder): void {
  state.buffer += decoder.decode();
  parseCompleteSseEvents(state);
  if (!state.failure && state.buffer.trim()) {
    state.failure = "invalid_upstream_response";
  }
}

function validEventStreamContentType(contentType: string): boolean {
  return /^text\/event-stream(?:\s*;|$)/i.test(contentType.trim());
}

function validateCompletedStream(state: SseInspectionState, request: ReflectionRequest): void {
  if (state.failure || !state.sawDone || !state.hasContent) return;
  const validation = validateReflectionContent(state.content, request);
  if (!validation.ok) {
    logReflectionValidationFailure(validation, request);
    state.failure = "incomplete_upstream_response";
  }
}

export async function requestReflection(
  env: ReflectionEnv,
  request: ReflectionRequest,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxTokensOverride?: number;
    signal?: AbortSignal;
  } = {},
): Promise<ReflectionResult> {
  const started = Date.now();
  const prompt = buildReflectionPrompt(request);
  const promptChars = prompt.length + SYSTEM_PROMPT.length;
  const maxTokens = options.maxTokensOverride ?? maxTokensForLocale(request.locale);
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  let upstreamMs = 0;
  let attempts = 0;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? REFLECTION_TIMEOUT_MS);
  const removeAbortForwarder = forwardAbortSignal(
    options.signal,
    controller,
    () => { cancelled = true; },
  );
  try {
    while (attempts < 2) {
      attempts += 1;
      const attemptStarted = Date.now();
      const attemptPrompt = attempts === 1 ? prompt : validationRetryPrompt(prompt);
      try {
        const response = await (options.fetchImpl ?? fetch)(env.PROXY_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.PROXY_KEY}`,
            "Content-Type": "application/json",
          },
          body: upstreamPayload(env, attemptPrompt, maxTokens, false),
          signal: controller.signal,
        });

        if (!response.ok) {
          try {
            await response.arrayBuffer();
          } catch (error) {
            if (timedOut || cancelled || isAbortError(error)) throw error;
            // The body is intentionally discarded; no upstream text is logged or returned.
          }
          const retryable = response.status === 429 || response.status >= 500;
          throw new ReflectionRequestError(retryable ? "upstream_unavailable" : "upstream_rejected", {
            httpStatus: 502,
            retryable,
            upstreamStatus: response.status,
          });
        }

        let data: any;
        try {
          data = await response.json();
        } catch (error) {
          if (timedOut || cancelled || isAbortError(error)) throw error;
          throw new ReflectionRequestError("invalid_upstream_response", { httpStatus: 502, retryable: true });
        }
        const choice = data?.choices?.[0];
        let content = String(choice?.message?.content ?? "").trim();
        if (!content) {
          throw new ReflectionRequestError("empty_upstream_response", { httpStatus: 502, retryable: true });
        }
        if (choice?.finish_reason === "length" || choice?.finish_reason === "max_tokens") {
          throw new ReflectionRequestError("invalid_upstream_response", { httpStatus: 502, retryable: true });
        }

        const validation = validateReflectionContent(content, request);
        let repairedSourceBinding = false;
        if (!validation.ok) {
          const repaired = repairCanonicalSourceBinding(content, request, validation);
          if (repaired.content !== content) {
            const repairedValidation = validateReflectionContent(repaired.content, request);
            if (repairedValidation.ok) {
              content = repaired.content;
              repairedSourceBinding = true;
              console.log(JSON.stringify({
                level: "info",
                event: "reflection_source_binding_repaired",
                route: request.route,
                locale: request.locale,
                label: repaired.label,
                attempt: attempts,
              }));
            }
          }
        }
        assertCompleteReflectionContent(content, request);
        upstreamMs += Date.now() - attemptStarted;

        const totalMs = Date.now() - started;
        timingLog({
          route: request.route,
          locale: request.locale,
          model: env.MODEL,
          promptChars,
          upstreamMs,
          totalMs,
          outputChars: content.length,
          status: repairedSourceBinding
            ? "success_after_source_binding_repair"
            : attempts === 1 ? "success" : "success_after_validation_retry",
        });
        return {
          content,
          promptChars,
          upstreamMs,
          totalMs,
          outputChars: content.length,
          maxTokens,
        };
      } catch (error) {
        upstreamMs += Date.now() - attemptStarted;
        const mapped = mapUnknownError(error, { timedOut, cancelled });
        if (
          attempts === 1
          && mapped.code === "incomplete_upstream_response"
          && !timedOut
          && !cancelled
        ) {
          console.log(JSON.stringify({
            level: "warn",
            event: "reflection_validation_retry",
            route: request.route,
            locale: request.locale,
            next_attempt: 2,
          }));
          continue;
        }
        throw mapped;
      }
    }
    throw new ReflectionRequestError("incomplete_upstream_response", {
      httpStatus: 502,
      retryable: true,
    });
  } catch (error) {
    controller.abort();
    const mapped = mapUnknownError(error, { timedOut, cancelled });
    timingLog({
      route: request.route,
      locale: request.locale,
      model: env.MODEL,
      promptChars,
      upstreamMs,
      totalMs: Date.now() - started,
      outputChars: 0,
      status: mapped.code,
    });
    throw mapped;
  } finally {
    clearTimeout(timeout);
    removeAbortForwarder();
  }
}

export async function requestReflectionStream(
  env: ReflectionEnv,
  request: ReflectionRequest,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<ReflectionStreamResult> {
  const started = Date.now();
  const prompt = buildReflectionPrompt(request);
  const promptChars = prompt.length + SYSTEM_PROMPT.length;
  const maxTokens = maxTokensForLocale(request.locale);
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  let handedOff = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? REFLECTION_TIMEOUT_MS);
  const removeAbortForwarder = forwardAbortSignal(
    options.signal,
    controller,
    () => { cancelled = true; },
  );
  const upstreamStarted = Date.now();

  try {
    const response = await (options.fetchImpl ?? fetch)(env.PROXY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.PROXY_KEY}`,
        "Content-Type": "application/json",
      },
      body: upstreamPayload(env, prompt, maxTokens, true),
      signal: controller.signal,
    });
    if (!response.ok) {
      try {
        await response.arrayBuffer();
      } catch (error) {
        if (timedOut || cancelled || isAbortError(error)) throw error;
        // The body is intentionally discarded; no upstream text is logged or returned.
      }
      const retryable = response.status === 429 || response.status >= 500;
      throw new ReflectionRequestError(retryable ? "upstream_unavailable" : "upstream_rejected", {
        httpStatus: 502,
        retryable,
        upstreamStatus: response.status,
      });
    }
    if (!response.body) {
      throw new ReflectionRequestError("invalid_upstream_response", { httpStatus: 502, retryable: true });
    }

    const contentType = response.headers.get("Content-Type") ?? "";
    if (!validEventStreamContentType(contentType)) {
      void response.body.cancel().catch(() => {});
      throw streamProtocolError("invalid_upstream_response");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const inspection: SseInspectionState = {
      buffer: "",
      hasContent: false,
      sawDone: false,
      outputChars: 0,
      content: "",
    };
    const preflightChunks: Uint8Array[] = [];
    let preflightBytes = 0;

    while (!inspection.hasContent && !inspection.sawDone && !inspection.failure) {
      const chunk = await reader.read();
      if (chunk.done) {
        finishSseInspection(inspection, decoder);
        validateCompletedStream(inspection, request);
        if (inspection.failure) throw streamProtocolError(inspection.failure);
        throw streamProtocolError("empty_upstream_response");
      }
      if (!chunk.value?.byteLength) continue;
      preflightChunks.push(chunk.value);
      preflightBytes += chunk.value.byteLength;
      inspectSseChunk(inspection, decoder, chunk.value);
      validateCompletedStream(inspection, request);
      if (preflightBytes > MAX_STREAM_PREFLIGHT_BYTES && !inspection.hasContent) {
        throw streamProtocolError("invalid_upstream_response");
      }
    }
    if (inspection.failure) throw streamProtocolError(inspection.failure);
    if (inspection.sawDone && !inspection.hasContent) {
      throw streamProtocolError("empty_upstream_response");
    }

    let upstreamMs = Date.now() - upstreamStarted;
    let settleCompletion: (value: ReflectionStreamCompletion) => void = () => {};
    const completion = new Promise<ReflectionStreamCompletion>((resolve) => {
      settleCompletion = resolve;
    });
    let settled = false;
    const settle = (ok: boolean, status: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      removeAbortForwarder();
      upstreamMs = Date.now() - upstreamStarted;
      const totalMs = Date.now() - started;
      timingLog({
        route: request.route,
        locale: request.locale,
        model: env.MODEL,
        promptChars,
        upstreamMs,
        totalMs,
        outputChars: inspection.outputChars,
        status,
      });
      settleCompletion({
        ok,
        status,
        promptChars,
        upstreamMs,
        totalMs,
        outputChars: inspection.outputChars,
        maxTokens,
      });
    };

    const body = new ReadableStream<Uint8Array>({
      start(streamController) {
        for (const chunk of preflightChunks) streamController.enqueue(chunk);
        if (inspection.sawDone) {
          settle(true, "success");
          streamController.close();
          void reader.cancel().catch(() => {});
        }
      },
      async pull(streamController) {
        try {
          const chunk = await reader.read();
          if (chunk.done) {
            finishSseInspection(inspection, decoder);
            validateCompletedStream(inspection, request);
            if (inspection.failure) {
              const error = streamProtocolError(inspection.failure);
              settle(false, error.code);
              streamController.error(error);
            } else if (!inspection.hasContent) {
              const error = streamProtocolError("empty_upstream_response");
              settle(false, error.code);
              streamController.error(error);
            } else if (!inspection.sawDone) {
              const error = streamProtocolError("invalid_upstream_response");
              settle(false, error.code);
              streamController.error(error);
            } else {
              settle(true, "success");
              streamController.close();
            }
            return;
          }
          inspectSseChunk(inspection, decoder, chunk.value);
          validateCompletedStream(inspection, request);
          if (inspection.failure) {
            const error = streamProtocolError(inspection.failure);
            settle(false, error.code);
            streamController.error(error);
            void reader.cancel().catch(() => {});
            return;
          }
          streamController.enqueue(chunk.value);
          if (inspection.sawDone) {
            settle(true, "success");
            streamController.close();
            void reader.cancel().catch(() => {});
          }
        } catch (error) {
          const mapped = mapUnknownError(error, { timedOut, cancelled });
          settle(false, mapped.code);
          streamController.error(mapped);
        }
      },
      async cancel(reason) {
        clearTimeout(timeout);
        cancelled = true;
        controller.abort(reason);
        try {
          await reader.cancel(reason).catch(() => {});
        } finally {
          settle(false, "request_cancelled");
        }
      },
    });

    handedOff = true;
    return {
      body,
      contentType: response.headers.get("Content-Type") || "text/event-stream; charset=utf-8",
      completion,
      maxTokens,
    };
  } catch (error) {
    controller.abort();
    const mapped = mapUnknownError(error, { timedOut, cancelled });
    const upstreamMs = Date.now() - upstreamStarted;
    timingLog({
      route: request.route,
      locale: request.locale,
      model: env.MODEL,
      promptChars,
      upstreamMs,
      totalMs: Date.now() - started,
      outputChars: 0,
      status: mapped.code,
    });
    throw mapped;
  } finally {
    if (!handedOff) {
      clearTimeout(timeout);
      removeAbortForwarder();
    }
  }
}
