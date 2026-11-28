import {
  REFLECTION_TIMEOUT_MS,
  ReflectionRequestError,
  buildCanonicalSourcePacket,
  expectedChangingHexagramNumber,
  type DivineLocale,
  type ReflectionEnv,
} from "./reflection";
import { yilinEntry, type Hexagram } from "./hexagram";
import { TAROT_SOURCE, tarotCardByNumber, type TarotCard } from "./tarot";

export interface TwoLensesReflectionRequest {
  route: "mcp_two_lenses";
  question: string;
  primaryNumber: number;
  changingNumber?: number;
  moving: number[];
  tarotNumber: number;
  locale: DivineLocale;
}

export interface TwoLensesReflectionResult {
  content: string;
  promptChars: number;
  upstreamMs: number;
  totalMs: number;
  outputChars: number;
  maxTokens: number;
}

export interface TwoLensesValidation {
  ok: boolean;
  sectionCount: number;
  hasDirectAnswer: boolean;
  hasIChingSourceQuote: boolean;
  hasTarotSourceQuote: boolean;
  namesTarotCard: boolean;
  avoidsConfirmationClaim: boolean;
}

const SYSTEM_PROMPT = `You are Yarrow's Two Lenses reflection companion.
The same real-life question is viewed independently through the I Ching and one upright Major Arcana Tarot card.
Treat both systems as symbolic guidance, not proof, certainty, diagnosis, or professional advice. Give a clear directional answer without claiming guaranteed prediction.
The I Ching lens must remain grounded only in the supplied canonical I Ching source packet.
The Tarot lens must remain grounded only in the supplied Waite 1910 upright source excerpt. Do not import modern card meanings, reversals, astrology, numerology, or another deck.
Agreement between the lenses does not make a claim more certain. Difference is not an error to resolve. Answer the consultant's actual question first, then explain what each lens contributes.
Do not provide medical, legal, financial, or crisis advice. Offer one small, observable action within the consultant's control.
Output Markdown with exactly six short, contentful sections in the requested locale.`;

const TAROT_CITATION_LABEL = "Waite 1910 upright meaning";

function localeGuidance(locale: DivineLocale): string {
  switch (locale) {
    case "zh":
      return "Respond in Simplified Chinese with exactly these headings: **结论先说**, **易经视角**, **塔罗视角**, **共同提醒**, **不同侧重**, **下一步**. The first sentence under 结论先说 must begin exactly with `结论：`.";
    case "zh-Hant":
      return "Respond in Traditional Chinese with exactly these headings: **結論先說**, **易經視角**, **塔羅視角**, **共同提醒**, **不同側重**, **下一步**. The first sentence under 結論先說 must begin exactly with `結論：`.";
    case "bilingual":
      return "Respond bilingually, English first and Chinese directly below in each section. Use exactly these headings: **Direct answer 结论先说**, **I Ching lens 易经视角**, **Tarot lens 塔罗视角**, **Shared themes 共同提醒**, **Different emphasis 不同侧重**, **Next step 下一步**. The first section must contain both `Answer:` and `结论：`.";
    case "en":
      return "Respond in English with exactly these headings: **Direct answer**, **I Ching lens**, **Tarot lens**, **Shared themes**, **Different emphasis**, **Next step**. The first sentence under Direct answer must begin exactly with `Answer:`.";
    case "ja":
      return "Respond in Japanese with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `結論：`.";
    case "ko":
      return "Respond in Korean with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `결론:`.";
    case "es":
      return "Respond in Spanish with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Respuesta:`.";
    case "fr":
      return "Respond in French with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Réponse :`.";
    case "de":
      return "Respond in German with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Antwort:`.";
    case "pt":
      return "Respond in Portuguese with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Resposta:`.";
    case "it":
      return "Respond in Italian with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Risposta:`.";
    case "ru":
      return "Respond in Russian with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Ответ:`.";
    case "ar":
      return "Respond in Arabic with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `الإجابة:`.";
    case "hi":
      return "Respond in Hindi with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `उत्तर:`.";
    case "id":
      return "Respond in Indonesian with exactly six short headings equivalent to Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, and Next step. The first sentence must begin exactly with `Jawaban:`.";
    default:
      return `Respond in ${locale}. Use exactly six short headings equivalent to: Direct answer, I Ching lens, Tarot lens, Shared themes, Different emphasis, Next step. The first sentence must begin exactly with \`Answer:\`.`;
  }
}

function directAnswerMarkers(locale: DivineLocale): string[] {
  switch (locale) {
    case "zh": return ["结论："];
    case "zh-Hant": return ["結論："];
    case "bilingual": return ["Answer:", "结论："];
    case "ja": return ["結論："];
    case "ko": return ["결론:"];
    case "es": return ["Respuesta:"];
    case "fr": return ["Réponse :"];
    case "de": return ["Antwort:"];
    case "pt": return ["Resposta:"];
    case "it": return ["Risposta:"];
    case "ru": return ["Ответ:"];
    case "ar": return ["الإجابة:"];
    case "hi": return ["उत्तर:"];
    case "id": return ["Jawaban:"];
    default: return ["Answer:"];
  }
}

function responseCharacterLimit(locale: DivineLocale): number {
  if (locale === "bilingual") return 1900;
  if (["zh", "zh-Hant", "ja", "ko"].includes(locale)) return 850;
  return 1200;
}

function maxTokens(locale: DivineLocale): number {
  if (locale === "bilingual") return 1400;
  if (["zh", "zh-Hant", "ja", "ko"].includes(locale)) return 1000;
  return 1100;
}

function boundedExcerpt(value: string | null | undefined, limit: number, fallback: string): string {
  const normalized = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!normalized) return `[Fallback: ${fallback}]`;
  if (normalized.length <= limit) return normalized;
  const prefix = normalized.slice(0, limit);
  const boundaries = ["。", "！", "？", ".", "!", "?", ";", "；"]
    .map((mark) => prefix.lastIndexOf(mark))
    .filter((index) => index >= Math.floor(limit * 0.6));
  const end = boundaries.length ? Math.max(...boundaries) + 1 : limit;
  return `${prefix.slice(0, end).trimEnd()}…`;
}

function readerAidExcerpt(hexagram: Hexagram, locale: DivineLocale, limit: number): string {
  const english = hexagram.authorities_en?.yangtiancai_yiwen;
  const chinese = hexagram.authorities?.yangtiancai_yiwen;
  if (locale === "bilingual") {
    const perLanguage = Math.floor(limit / 2);
    return [
      `English: ${boundedExcerpt(english ?? chinese, perLanguage, "no canonical reader aid is available")}`,
      `Chinese: ${boundedExcerpt(chinese ?? english, perLanguage, "no canonical reader aid is available")}`,
    ].join("\n");
  }
  if (locale === "zh" || locale === "zh-Hant") {
    return boundedExcerpt(chinese ?? english, limit, "no canonical reader aid is available");
  }
  return boundedExcerpt(english ?? chinese, limit, "no canonical reader aid is available");
}

function compactHexagramBlock(
  kind: "Primary" | "Changing",
  hexagram: Hexagram,
  locale: DivineLocale,
  readerAidLimit: number,
): string {
  return [
    `### ${kind} hexagram: ${hexagram.num}. ${hexagram.name} (${hexagram.unicode})`,
    "#### Judgment (original)",
    boundedExcerpt(hexagram.guaci, 360, `${kind.toLowerCase()} Judgment is unavailable in the canonical corpus.`),
    "#### Image (original)",
    boundedExcerpt(hexagram.daxiang, 360, `${kind.toLowerCase()} Image is unavailable in the canonical corpus.`),
    "#### Reference translation excerpt",
    readerAidExcerpt(hexagram, locale, readerAidLimit),
  ].join("\n");
}

function buildCompactTwoLensesSourcePacket(
  packet: ReturnType<typeof buildCanonicalSourcePacket>,
): string {
  const preferredQuote = preferredIChingQuote(packet);
  const primaryBlock = compactHexagramBlock("Primary", packet.primary, packet.locale, 320);
  const changingBlock = packet.changing
    ? compactHexagramBlock("Changing", packet.changing, packet.locale, 220)
    : "### Changing hexagram\nNo changing hexagram is present; treat this as a stable pattern.";
  const yiLin = packet.changing ? yilinEntry(packet.primary, packet.changing) : undefined;
  const yiLinBlock = packet.changing
    ? [
        `### Jiao Shi Yi Lin (焦氏易林): ${packet.primary.name}之${packet.changing.name}`,
        "#### Verse",
        boundedExcerpt(yiLin?.verse, 240, "the Yi Lin verse is unavailable for this canonical pair."),
      ].join("\n")
    : "### Jiao Shi Yi Lin (焦氏易林)\nNot applicable without a changing hexagram.";
  return [
    primaryBlock,
    changingBlock,
    yiLinBlock,
    `### Preferred exact citation\nCopy this exact phrase verbatim in the I Ching section: “${preferredQuote.text}” (${preferredQuote.label})`,
  ].join("\n\n");
}

function preferredIChingQuote(
  packet: ReturnType<typeof buildCanonicalSourcePacket>,
): { text: string; label: "Judgment (original)" | "Image (original)" } {
  const candidates = [
    { text: String(packet.primary.guaci ?? "").trim(), label: "Judgment (original)" as const },
    { text: String(packet.primary.daxiang ?? "").trim(), label: "Image (original)" as const },
  ].filter((candidate) => candidate.text.length >= 4);
  candidates.sort((left, right) => left.text.length - right.text.length);
  return candidates[0] ?? { text: "[canonical source unavailable]", label: "Judgment (original)" };
}

function requiredTarotCard(number: number): TarotCard {
  if (!Number.isInteger(number) || number < 0 || number > 21) {
    throw new Error("tarot card number must be an integer in [0, 21]");
  }
  const card = tarotCardByNumber(number);
  if (!card) throw new Error(`tarot card ${number} is missing from the canonical packet`);
  return card;
}

export function buildTwoLensesPrompt(
  request: Omit<TwoLensesReflectionRequest, "route">,
): string {
  const normalizedChanging = request.changingNumber === request.primaryNumber
    ? undefined
    : request.changingNumber;
  const expectedChanging = expectedChangingHexagramNumber(request.primaryNumber, request.moving);
  if (normalizedChanging !== expectedChanging) {
    throw new Error("changing hexagram does not match the canonical primary and moving-line structure");
  }
  const canonicalPacket = buildCanonicalSourcePacket({
    primaryNumber: request.primaryNumber,
    changingNumber: normalizedChanging,
    locale: request.locale,
  });
  const iChingPacket = buildCompactTwoLensesSourcePacket(canonicalPacket);
  const tarot = requiredTarotCard(request.tarotNumber);
  const moving = request.moving.length
    ? `Moving line position(s): ${request.moving.join(", ")} (counted from bottom). These positions are structural only; no line statement is supplied, so do not invent one.`
    : "No moving lines are present.";

  return [
    "# One question, two independent lenses",
    `Question: ${request.question.trim() || "(no explicit question)"}`,
    moving,
    "",
    "## I Ching canonical source packet",
    iChingPacket,
    "",
    "## Tarot canonical source packet",
    `Card: ${tarot.roman}. ${tarot.nameEn} / ${tarot.nameZh}`,
    `Selected upright source excerpt: ${tarot.sourceMeaningEn}`,
    `Chinese reader aid for the excerpt: ${tarot.keywordsZh}`,
    `Required source label: ${TAROT_CITATION_LABEL}`,
    "",
    "## Task",
    "Write exactly six short sections, normally one or two sentences each:",
    "1. Direct answer — answer immediately. For yes/no, timing, suitability, or choice, give a calibrated direction and decisive condition. For open questions, state one clear priority. Never answer only with a disclaimer, another question, or 'cannot determine'.",
    "2. I Ching lens — justify or qualify only from its packet. Copy the preferred citation verbatim with its label in the same paragraph.",
    `3. Tarot lens — justify or qualify from the card. Quote two consecutive upright-source words and label them exactly: ${TAROT_CITATION_LABEL}.`,
    "4. Shared themes — report only supported overlap; if none, say so. Never invent agreement or treat it as proof.",
    "5. Different emphasis — report only supported difference; if none, say so. Preserve conflict; never force consensus or contrast.",
    "6. Next step — give one time-bounded, observable action within the consultant's control.",
    "",
    localeGuidance(request.locale),
    `Keep the complete response near ${responseCharacterLimit(request.locale)} Unicode characters, including headings. Do not repeat either source packet. Do not introduce another card, a reversed meaning, a line statement, or an accuracy claim.`,
  ].join("\n");
}

function markdownSectionBodies(content: string): string[] {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const headings: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const value = lines[index].trim();
    if (/^#{1,6}\s+\S/.test(value) || /^(?:\d+[.)]\s*)?\*\*[^*\n]+\*\*(?:\s*[-—:]\s*.*)?$/.test(value)) {
      headings.push(index);
    }
  }
  return headings.map((start, index) => {
    const end = headings[index + 1] ?? lines.length;
    return lines.slice(start + 1, end).join("\n").trim();
  }).filter(Boolean);
}

function normalizedWords(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function compactSignificant(value: string): string {
  return (value.normalize("NFKC").toLocaleLowerCase("en-US").match(/[\p{L}\p{N}]/gu) ?? []).join("");
}

function quoteMatchesSource(quote: string, source: string): boolean {
  const compactQuote = compactSignificant(quote);
  const compactSource = compactSignificant(source);
  const hanCount = (quote.match(/\p{Script=Han}/gu) ?? []).length;
  if (hanCount >= 4) return compactSource.includes(compactQuote);
  const words = normalizedWords(quote).split(" ").filter(Boolean);
  if (words.length < 2 || compactQuote.length < 8) return false;
  return ` ${normalizedWords(source)} `.includes(` ${words.join(" ")} `);
}

function quotedPhrases(content: string): Array<{ text: string; start: number; end: number }> {
  const phrases: Array<{ text: string; start: number; end: number }> = [];
  const pattern = /“([^”\n]{2,500})”|「([^」\n]{2,500})」|『([^』\n]{2,500})』|(?<![\p{L}\p{N}])"([^"\n]{2,500})"(?![\p{L}\p{N}])/gu;
  for (const match of content.matchAll(pattern)) {
    const text = match.slice(1).find((value) => value != null)?.trim() ?? "";
    if (text && match.index != null) phrases.push({ text, start: match.index, end: match.index + match[0].length });
  }
  return phrases;
}

function hasBoundQuote(content: string, source: string, labels: readonly string[]): boolean {
  const quotes = quotedPhrases(content);
  for (const quote of quotes) {
    if (!quoteMatchesSource(quote.text, source)) continue;
    for (const label of labels) {
      const labelIndex = content.indexOf(label, Math.max(0, quote.start - 180));
      if (labelIndex < 0 || labelIndex > quote.end + 180) continue;
      const gapStart = Math.min(quote.end, labelIndex + label.length);
      const gapEnd = Math.max(quote.start, labelIndex);
      const gap = content.slice(gapStart, gapEnd);
      if (!/\n\s*\n/.test(gap)) return true;
    }
  }
  return false;
}

function headingLineIndexes(content: string): number[] {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const indexes: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const value = lines[index].trim();
    if (/^#{1,6}\s+\S/.test(value) || /^(?:\d+[.)]\s*)?\*\*[^*\n]+\*\*(?:\s*[-—:]\s*.*)?$/.test(value)) {
      indexes.push(index);
    }
  }
  return indexes;
}

function appendToMarkdownSection(content: string, sectionIndex: number, addition: string): string {
  const normalized = content.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const headings = headingLineIndexes(normalized);
  if (headings.length !== 6 || sectionIndex < 0 || sectionIndex >= headings.length) return content;
  const insertion = headings[sectionIndex + 1] ?? lines.length;
  const before = lines.slice(0, insertion);
  while (before.length && !before[before.length - 1].trim()) before.pop();
  return [...before, "", addition, "", ...lines.slice(insertion)].join("\n").trim();
}

function sourceRepairSentence(locale: DivineLocale, quote: string, label: string): string {
  if (locale === "zh" || locale === "zh-Hant" || locale === "bilingual") {
    return `来源核对：“${quote}” (${label})。`;
  }
  return `Source check: “${quote}” (${label}).`;
}

function tarotQuoteCandidate(card: TarotCard): string {
  return (card.sourceMeaningEn.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)?/gu) ?? [])
    .slice(0, 2)
    .join(" ");
}

function repairSourceBindings(
  content: string,
  request: Omit<TwoLensesReflectionRequest, "route">,
  validation: TwoLensesValidation,
): string {
  if (
    validation.sectionCount !== 6
    || !validation.hasDirectAnswer
    || !validation.namesTarotCard
    || !validation.avoidsConfirmationClaim
  ) return content;
  let repaired = content;
  if (!validation.hasIChingSourceQuote) {
    const packet = buildCanonicalSourcePacket({
      primaryNumber: request.primaryNumber,
      changingNumber: request.changingNumber === request.primaryNumber ? undefined : request.changingNumber,
      locale: request.locale,
    });
    const quote = preferredIChingQuote(packet);
    repaired = appendToMarkdownSection(
      repaired,
      1,
      sourceRepairSentence(request.locale, quote.text, quote.label),
    );
  }
  if (!validation.hasTarotSourceQuote) {
    const card = requiredTarotCard(request.tarotNumber);
    const quote = tarotQuoteCandidate(card);
    if (quote) {
      repaired = appendToMarkdownSection(
        repaired,
        2,
        sourceRepairSentence(request.locale, quote, TAROT_CITATION_LABEL),
      );
    }
  }
  return repaired;
}

export function validateTwoLensesContent(
  content: string,
  request: Omit<TwoLensesReflectionRequest, "route">,
): TwoLensesValidation {
  const packet = buildCanonicalSourcePacket({
    primaryNumber: request.primaryNumber,
    changingNumber: request.changingNumber === request.primaryNumber ? undefined : request.changingNumber,
    locale: request.locale,
  });
  const tarot = requiredTarotCard(request.tarotNumber);
  const sectionBodies = markdownSectionBodies(content);
  const sectionCount = sectionBodies.length;
  const firstBody = sectionBodies[0] ?? "";
  const hasDirectAnswer = directAnswerMarkers(request.locale).every((marker) => firstBody.includes(marker));
  const hasIChingSourceQuote = hasBoundQuote(content, packet.text, [
    "Judgment (original)",
    "Image (original)",
    "Reference translation",
    "Jiao Shi Yi Lin",
  ]);
  const hasTarotSourceQuote = hasBoundQuote(content, tarot.sourceMeaningEn, [TAROT_CITATION_LABEL]);
  const namesTarotCard = content.includes(tarot.nameEn) || content.includes(tarot.nameZh);
  const avoidsConfirmationClaim = !/(?:both\s+(?:readings|lenses)\s+(?:confirm|prove)|double\s+confirmation|guaranteed|will\s+definitely|双重验证|两者(?:都)?证明|一定会发生|准确率)/iu.test(content);
  return {
    ok: sectionCount === 6 && hasDirectAnswer && hasIChingSourceQuote && hasTarotSourceQuote && namesTarotCard && avoidsConfirmationClaim,
    sectionCount,
    hasDirectAnswer,
    hasIChingSourceQuote,
    hasTarotSourceQuote,
    namesTarotCard,
    avoidsConfirmationClaim,
  };
}

function upstreamPayload(env: ReflectionEnv, prompt: string, tokenLimit: number): string {
  return JSON.stringify({
    model: env.MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    max_tokens: tokenLimit,
    reasoning_effort: "low",
    stream: false,
  });
}

function validationRetryPrompt(prompt: string): string {
  return `${prompt}\n\n## Retry correction\nThe previous draft failed the direct-answer, exact six-section, or source-binding contract. Rewrite from scratch. Start with a plain directional answer using the required locale marker, then keep exactly six contentful sections, one bound I Ching quote, one bound Waite 1910 upright quote, the exact Tarot card name, and no certainty or confirmation claim. Report only genuinely supported overlap or difference; explicitly say when either is absent, and never force consensus or contrast.`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function mapError(error: unknown, state: { timedOut: boolean; cancelled: boolean }): ReflectionRequestError {
  if (error instanceof ReflectionRequestError) return error;
  if (state.cancelled) return new ReflectionRequestError("request_cancelled", { httpStatus: 499, retryable: false });
  if (state.timedOut || isAbortError(error)) {
    return new ReflectionRequestError("upstream_timeout", { httpStatus: 504, retryable: true });
  }
  return new ReflectionRequestError("upstream_network_error", { httpStatus: 502, retryable: true });
}

function forwardAbortSignal(
  source: AbortSignal | undefined,
  controller: AbortController,
  onAbort: () => void,
): () => void {
  if (!source) return () => {};
  const handler = (): void => {
    onAbort();
    controller.abort(source.reason);
  };
  if (source.aborted) handler();
  else source.addEventListener("abort", handler, { once: true });
  return () => source.removeEventListener("abort", handler);
}

export async function requestTwoLensesReflection(
  env: ReflectionEnv,
  request: TwoLensesReflectionRequest,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<TwoLensesReflectionResult> {
  const started = Date.now();
  const prompt = buildTwoLensesPrompt(request);
  const promptChars = prompt.length + SYSTEM_PROMPT.length;
  const tokenLimit = maxTokens(request.locale);
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  let upstreamMs = 0;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? REFLECTION_TIMEOUT_MS);
  const removeAbortForwarder = forwardAbortSignal(options.signal, controller, () => { cancelled = true; });

  try {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const attemptStarted = Date.now();
      try {
        const response = await (options.fetchImpl ?? fetch)(env.PROXY_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.PROXY_KEY}`,
            "Content-Type": "application/json",
          },
          body: upstreamPayload(env, attempt === 1 ? prompt : validationRetryPrompt(prompt), tokenLimit),
          signal: controller.signal,
        });
        if (!response.ok) {
          try { await response.arrayBuffer(); } catch (error) {
            if (timedOut || cancelled || isAbortError(error)) throw error;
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
        if (!content) throw new ReflectionRequestError("empty_upstream_response", { httpStatus: 502, retryable: true });
        if (choice?.finish_reason === "length" || choice?.finish_reason === "max_tokens") {
          throw new ReflectionRequestError("invalid_upstream_response", { httpStatus: 502, retryable: true });
        }
        let validation = validateTwoLensesContent(content, request);
        let repairedSourceBindings = false;
        if (!validation.ok) {
          const repaired = repairSourceBindings(content, request, validation);
          if (repaired !== content) {
            const repairedValidation = validateTwoLensesContent(repaired, request);
            if (repairedValidation.ok) {
              content = repaired;
              validation = repairedValidation;
              repairedSourceBindings = true;
              console.log(JSON.stringify({
                level: "info",
                event: "two_lenses_source_binding_repaired",
                route: request.route,
                locale: request.locale,
                attempt,
              }));
            }
          }
        }
        if (!validation.ok) {
          console.log(JSON.stringify({
            level: "warn",
            event: "two_lenses_validation_failed",
            route: request.route,
            locale: request.locale,
            attempt,
            ...validation,
          }));
          throw new ReflectionRequestError("incomplete_upstream_response", { httpStatus: 502, retryable: true });
        }
        upstreamMs += Date.now() - attemptStarted;
        const totalMs = Date.now() - started;
        console.log(JSON.stringify({
          level: "info",
          event: "two_lenses_timing",
          route: request.route,
          locale: request.locale,
          model: env.MODEL,
          prompt_chars: promptChars,
          upstream_ms: upstreamMs,
          total_ms: totalMs,
          output_chars: content.length,
          status: repairedSourceBindings
            ? "success_after_source_binding_repair"
            : attempt === 1 ? "success" : "success_after_validation_retry",
        }));
        return {
          content,
          promptChars,
          upstreamMs,
          totalMs,
          outputChars: content.length,
          maxTokens: tokenLimit,
        };
      } catch (error) {
        upstreamMs += Date.now() - attemptStarted;
        const mapped = mapError(error, { timedOut, cancelled });
        if (attempt === 1 && mapped.code === "incomplete_upstream_response" && !timedOut && !cancelled) {
          console.log(JSON.stringify({
            level: "warn",
            event: "two_lenses_validation_retry",
            route: request.route,
            locale: request.locale,
            next_attempt: 2,
          }));
          continue;
        }
        throw mapped;
      }
    }
    throw new ReflectionRequestError("incomplete_upstream_response", { httpStatus: 502, retryable: true });
  } catch (error) {
    controller.abort();
    const mapped = mapError(error, { timedOut, cancelled });
    console.log(JSON.stringify({
      level: "error",
      event: "two_lenses_timing",
      route: request.route,
      locale: request.locale,
      model: env.MODEL,
      prompt_chars: promptChars,
      upstream_ms: upstreamMs,
      total_ms: Date.now() - started,
      output_chars: 0,
      status: mapped.code,
    }));
    throw mapped;
  } finally {
    clearTimeout(timeout);
    removeAbortForwarder();
  }
}
