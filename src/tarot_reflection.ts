import {
  REFLECTION_TIMEOUT_MS,
  ReflectionRequestError,
  type DivineLocale,
  type ReflectionEnv,
} from "./reflection";
import { TAROT_SOURCE, tarotCardByNumber, type TarotCard } from "./tarot";

export interface TarotReflectionRequest {
  route: "mcp_tarot";
  question: string;
  tarotNumber: number;
  locale: DivineLocale;
}

export interface TarotReflectionResult {
  content: string;
  promptChars: number;
  upstreamMs: number;
  totalMs: number;
  outputChars: number;
  maxTokens: number;
}

export interface TarotReflectionValidation {
  ok: boolean;
  sectionCount: number;
  hasDirectAnswer: boolean;
  namesCard: boolean;
  hasWaiteSourceQuote: boolean;
  avoidsUnsupportedClaims: boolean;
}

const SOURCE_LABEL = "Waite 1910 upright meaning";

const SYSTEM_PROMPT = `You are Yarrow's one-lens Tarot reflection companion.
Use exactly one upright Waite-Smith Major Arcana card as a symbolic lens for the consultant's real question.
Answer the question directly before explaining the card. Give a calibrated direction, not a guaranteed prediction.
Ground the explanation only in the supplied Arthur Edward Waite 1910/1922 upright source excerpt. Do not import reversals, astrology, numerology, another deck, another card, or modern blended card meanings.
Treat Tarot as reflection, not proof, diagnosis, professional advice, or supernatural certainty.
Do not provide medical, legal, financial, or crisis advice. Offer one small, observable action within the consultant's control.
Output Markdown with exactly four short, contentful sections in the requested locale.`;

function requiredCard(number: number): TarotCard {
  if (!Number.isInteger(number) || number < 0 || number > 21) {
    throw new Error("tarot card number must be an integer in [0, 21]");
  }
  const card = tarotCardByNumber(number);
  if (!card) throw new Error(`tarot card ${number} not found`);
  return card;
}

function localeGuidance(locale: DivineLocale): string {
  switch (locale) {
    case "zh":
      return "Respond in Simplified Chinese with exactly these headings: **结论先说**, **牌面依据**, **现实提醒**, **下一步**. The first sentence under 结论先说 must begin exactly with `结论：`.";
    case "zh-Hant":
      return "Respond in Traditional Chinese with exactly these headings: **結論先說**, **牌面依據**, **現實提醒**, **下一步**. The first sentence under 結論先說 must begin exactly with `結論：`.";
    case "bilingual":
      return "Respond bilingually, English first and Chinese directly below in each section. Use exactly these headings: **Direct answer 结论先说**, **Card and source 牌面依据**, **Reality check 现实提醒**, **Next step 下一步**. The first section must contain both `Answer:` and `结论：`.";
    case "ja":
      return "Respond in Japanese with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `結論：`.";
    case "ko":
      return "Respond in Korean with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `결론:`.";
    case "es":
      return "Respond in Spanish with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Respuesta:`.";
    case "fr":
      return "Respond in French with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Réponse :`.";
    case "de":
      return "Respond in German with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Antwort:`.";
    case "pt":
      return "Respond in Portuguese with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Resposta:`.";
    case "it":
      return "Respond in Italian with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Risposta:`.";
    case "ru":
      return "Respond in Russian with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Ответ:`.";
    case "ar":
      return "Respond in Arabic with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `الإجابة:`.";
    case "hi":
      return "Respond in Hindi with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `उत्तर:`.";
    case "id":
      return "Respond in Indonesian with exactly four short headings equivalent to Direct answer, Card and source, Reality check, and Next step. The first sentence must begin exactly with `Jawaban:`.";
    default:
      return "Respond in English with exactly these headings: **Direct answer**, **Card and source**, **Reality check**, **Next step**. The first sentence under Direct answer must begin exactly with `Answer:`.";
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
  if (locale === "bilingual") return 1250;
  if (["zh", "zh-Hant", "ja", "ko"].includes(locale)) return 620;
  return 850;
}

function maxTokens(locale: DivineLocale): number {
  if (locale === "bilingual") return 900;
  if (["zh", "zh-Hant", "ja", "ko"].includes(locale)) return 700;
  return 800;
}

export function buildTarotReflectionPrompt(request: Omit<TarotReflectionRequest, "route">): string {
  const question = request.question.trim();
  if (!question) throw new Error("question is required");
  const card = requiredCard(request.tarotNumber);
  return [
    "## Consultant question",
    question,
    "",
    "## Fixed Tarot draw",
    `Card: ${card.roman}. ${card.nameEn} / ${card.nameZh}`,
    `Selected upright source excerpt: ${card.sourceMeaningEn}`,
    `Chinese reader aid for the excerpt: ${card.keywordsZh}`,
    `Source: ${TAROT_SOURCE.author}, ${TAROT_SOURCE.work}, ${TAROT_SOURCE.edition}`,
    `Required source label: ${SOURCE_LABEL}`,
    "",
    "## Task",
    "Write exactly four short sections, normally one or two sentences each:",
    "1. Direct answer — answer the actual question immediately. For yes/no, suitability, timing, or choice questions, give a calibrated direction and the decisive condition. For open questions, state one clear priority. Never answer only with a disclaimer, another question, or 'cannot determine'.",
    `2. Card and source — name the exact drawn card, quote at least two consecutive words from the supplied upright excerpt, and label the quote exactly: ${SOURCE_LABEL}.`,
    "3. Reality check — translate the symbolic tension into one practical thing the consultant can observe, without importing another tradition or treating the card as proof.",
    "4. Next step — give one small, time-bounded, observable action within the consultant's control.",
    "",
    localeGuidance(request.locale),
    `Keep the complete response near ${responseCharacterLimit(request.locale)} Unicode characters, including headings. Do not introduce another card, reversal, astrology, numerology, a diagnosis, or a certainty claim.`,
  ].join("\n");
}

function markdownSectionBodies(content: string): string[] {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const headingIndexes: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*(?:#{1,6}\s+|\*\*[^*]+\*\*\s*$)/u.test(lines[index] ?? "")) headingIndexes.push(index);
  }
  return headingIndexes.map((start, index) => {
    const end = headingIndexes[index + 1] ?? lines.length;
    return lines.slice(start + 1, end).join("\n").trim();
  }).filter(Boolean);
}

function normalizedWords(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function quotedPhrases(content: string): Array<{ text: string; start: number; end: number }> {
  const result: Array<{ text: string; start: number; end: number }> = [];
  const pattern = /[“"]([^”"]{3,160})[”"]/gu;
  for (const match of content.matchAll(pattern)) {
    if (match.index != null) result.push({ text: match[1] ?? "", start: match.index, end: match.index + match[0].length });
  }
  return result;
}

function quoteMatchesSource(quote: string, source: string): boolean {
  const words = normalizedWords(quote).split(" ").filter(Boolean);
  if (words.length < 2) return false;
  return ` ${normalizedWords(source)} `.includes(` ${words.join(" ")} `);
}

function hasBoundWaiteQuote(content: string, card: TarotCard): boolean {
  for (const quote of quotedPhrases(content)) {
    if (!quoteMatchesSource(quote.text, card.sourceMeaningEn)) continue;
    const labelIndex = content.indexOf(SOURCE_LABEL, Math.max(0, quote.start - 100));
    if (labelIndex >= 0 && Math.abs(labelIndex - quote.start) <= 140) return true;
  }
  return false;
}

export function validateTarotReflectionContent(
  content: string,
  request: Omit<TarotReflectionRequest, "route">,
): TarotReflectionValidation {
  const card = requiredCard(request.tarotNumber);
  const bodies = markdownSectionBodies(content);
  const firstBody = bodies[0] ?? "";
  const hasDirectAnswer = directAnswerMarkers(request.locale).every((marker) => firstBody.includes(marker));
  const namesCard = content.includes(card.nameEn) || content.includes(card.nameZh);
  const hasWaiteSourceQuote = hasBoundWaiteQuote(content, card);
  const avoidsUnsupportedClaims = !/(?:reversed\s+meaning|drawn\s+in\s+reverse|astrolog(?:y|ical)|numerolog(?:y|ical)|zodiac|will\s+definitely|guaranteed\s+outcome|double\s+confirmation|逆位牌义|抽到逆位|占星|星座|数字命理|一定会发生|必然发生|百分之百)/iu.test(content);
  return {
    ok: bodies.length === 4 && hasDirectAnswer && namesCard && hasWaiteSourceQuote && avoidsUnsupportedClaims,
    sectionCount: bodies.length,
    hasDirectAnswer,
    namesCard,
    hasWaiteSourceQuote,
    avoidsUnsupportedClaims,
  };
}

function repairSourceBinding(
  content: string,
  request: Omit<TarotReflectionRequest, "route">,
  validation: TarotReflectionValidation,
): string {
  if (validation.hasWaiteSourceQuote || !validation.hasDirectAnswer || !validation.namesCard || validation.sectionCount !== 4 || !validation.avoidsUnsupportedClaims) return content;
  const card = requiredCard(request.tarotNumber);
  const quote = card.sourceMeaningEn.split(/\s+/).slice(0, 3).join(" ").replace(/[“”\"]/g, "");
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const headings = lines.map((line, index) => (/^\s*(?:#{1,6}\s+|\*\*[^*]+\*\*\s*$)/u.test(line) ? index : -1)).filter((index) => index >= 0);
  const insertAt = headings[2] ?? lines.length;
  lines.splice(insertAt, 0, `Source check: “${quote}” (${SOURCE_LABEL}).`, "");
  return lines.join("\n").trim();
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

function retryPrompt(prompt: string): string {
  return `${prompt}\n\n## Retry correction\nThe previous draft failed the direct-answer, exact four-section, card-name, source-binding, or safety contract. Rewrite from scratch and satisfy every requirement exactly.`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function mapError(error: unknown, state: { timedOut: boolean; cancelled: boolean }): ReflectionRequestError {
  if (error instanceof ReflectionRequestError) return error;
  if (state.cancelled) return new ReflectionRequestError("request_cancelled", { httpStatus: 499, retryable: false });
  if (state.timedOut || isAbortError(error)) return new ReflectionRequestError("upstream_timeout", { httpStatus: 504, retryable: true });
  return new ReflectionRequestError("upstream_network_error", { httpStatus: 502, retryable: true });
}

export async function requestTarotReflection(
  env: ReflectionEnv,
  request: TarotReflectionRequest,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<TarotReflectionResult> {
  const started = Date.now();
  const prompt = buildTarotReflectionPrompt(request);
  const promptChars = prompt.length + SYSTEM_PROMPT.length;
  const tokenLimit = maxTokens(request.locale);
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  let upstreamMs = 0;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs ?? REFLECTION_TIMEOUT_MS);
  const abortHandler = (): void => { cancelled = true; controller.abort(options.signal?.reason); };
  if (options.signal?.aborted) abortHandler();
  else options.signal?.addEventListener("abort", abortHandler, { once: true });

  try {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const attemptStarted = Date.now();
      try {
        const response = await (options.fetchImpl ?? fetch)(env.PROXY_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${env.PROXY_KEY}`, "Content-Type": "application/json" },
          body: upstreamPayload(env, attempt === 1 ? prompt : retryPrompt(prompt), tokenLimit),
          signal: controller.signal,
        });
        if (!response.ok) {
          try { await response.arrayBuffer(); } catch (error) { if (timedOut || cancelled || isAbortError(error)) throw error; }
          const retryable = response.status === 429 || response.status >= 500;
          throw new ReflectionRequestError(retryable ? "upstream_unavailable" : "upstream_rejected", { httpStatus: 502, retryable, upstreamStatus: response.status });
        }
        let data: any;
        try { data = await response.json(); }
        catch (error) {
          if (timedOut || cancelled || isAbortError(error)) throw error;
          throw new ReflectionRequestError("invalid_upstream_response", { httpStatus: 502, retryable: true });
        }
        const choice = data?.choices?.[0];
        let content = String(choice?.message?.content ?? "").trim();
        if (!content) throw new ReflectionRequestError("empty_upstream_response", { httpStatus: 502, retryable: true });
        if (choice?.finish_reason === "length" || choice?.finish_reason === "max_tokens") {
          throw new ReflectionRequestError("invalid_upstream_response", { httpStatus: 502, retryable: true });
        }
        let validation = validateTarotReflectionContent(content, request);
        if (!validation.ok) {
          const repaired = repairSourceBinding(content, request, validation);
          if (repaired !== content) {
            const repairedValidation = validateTarotReflectionContent(repaired, request);
            if (repairedValidation.ok) {
              content = repaired;
              validation = repairedValidation;
            }
          }
        }
        if (!validation.ok) {
          console.log(JSON.stringify({ level: "warn", event: "tarot_reflection_validation_failed", route: request.route, locale: request.locale, attempt, ...validation }));
          throw new ReflectionRequestError("incomplete_upstream_response", { httpStatus: 502, retryable: true });
        }
        upstreamMs += Date.now() - attemptStarted;
        const totalMs = Date.now() - started;
        console.log(JSON.stringify({ level: "info", event: "tarot_reflection_timing", route: request.route, locale: request.locale, model: env.MODEL, prompt_chars: promptChars, upstream_ms: upstreamMs, total_ms: totalMs, output_chars: content.length, status: attempt === 1 ? "success" : "success_after_validation_retry" }));
        return { content, promptChars, upstreamMs, totalMs, outputChars: content.length, maxTokens: tokenLimit };
      } catch (error) {
        upstreamMs += Date.now() - attemptStarted;
        const mapped = mapError(error, { timedOut, cancelled });
        if (attempt === 1 && mapped.code === "incomplete_upstream_response" && !timedOut && !cancelled) continue;
        throw mapped;
      }
    }
    throw new ReflectionRequestError("incomplete_upstream_response", { httpStatus: 502, retryable: true });
  } catch (error) {
    controller.abort();
    throw mapError(error, { timedOut, cancelled });
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abortHandler);
  }
}
