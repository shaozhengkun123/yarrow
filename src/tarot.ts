export const TAROT_SOURCE = {
  work: "The Pictorial Key to the Tarot",
  author: "Arthur Edward Waite",
  section: "Part III, §3 — The Greater Arcana and Their Divinatory Meanings",
  edition: "1910/1922",
  url: "https://en.wikisource.org/wiki/The_Pictorial_Key_to_the_Tarot/Part_3",
  method: "Waite-Smith Major Arcana, one card, upright only",
} as const;

export interface TarotCard {
  number: number;
  roman: string;
  nameEn: string;
  nameZh: string;
  sourceMeaningEn: string;
  keywordsZh: string;
}

const MAJOR_ARCANA: readonly TarotCard[] = [
  { number: 0, roman: "0", nameEn: "The Fool", nameZh: "愚人", sourceMeaningEn: "Folly, extravagance, intoxication, delirium, frenzy.", keywordsZh: "轻率、过度、冲动、失控" },
  { number: 1, roman: "I", nameEn: "The Magician", nameZh: "魔术师", sourceMeaningEn: "Skill, diplomacy, address, subtlety; self-confidence, will.", keywordsZh: "能力、协调、表达、自信、意志" },
  { number: 2, roman: "II", nameEn: "The High Priestess", nameZh: "女祭司", sourceMeaningEn: "Secrets, mystery, the future as yet unrevealed; silence, tenacity; wisdom, science.", keywordsZh: "尚未揭示、沉默、坚持、智慧、知识" },
  { number: 3, roman: "III", nameEn: "The Empress", nameZh: "皇后", sourceMeaningEn: "Fruitfulness, action, initiative; the unknown; difficulty, doubt, ignorance.", keywordsZh: "孕育、行动、主动、未知、疑惑" },
  { number: 4, roman: "IV", nameEn: "The Emperor", nameZh: "皇帝", sourceMeaningEn: "Stability, power, protection, realization; aid, reason, conviction; authority and will.", keywordsZh: "稳定、力量、保护、实现、理性、权威" },
  { number: 5, roman: "V", nameEn: "The Hierophant", nameZh: "教皇", sourceMeaningEn: "Alliance; mercy and goodness; inspiration; the person to whom the Querent has recourse.", keywordsZh: "联结、仁慈、善意、启发、求助" },
  { number: 6, roman: "VI", nameEn: "The Lovers", nameZh: "恋人", sourceMeaningEn: "Attraction, love, beauty, trials overcome.", keywordsZh: "吸引、爱、选择、美、共同克服考验" },
  { number: 7, roman: "VII", nameEn: "The Chariot", nameZh: "战车", sourceMeaningEn: "Succour, providence; war, triumph, presumption, vengeance, trouble.", keywordsZh: "支援、推进、胜利、自负、冲突、麻烦" },
  { number: 8, roman: "VIII", nameEn: "Fortitude", nameZh: "力量", sourceMeaningEn: "Power, energy, action, courage, magnanimity; complete success and honours.", keywordsZh: "力量、能量、行动、勇气、宽厚" },
  { number: 9, roman: "IX", nameEn: "The Hermit", nameZh: "隐者", sourceMeaningEn: "Prudence, circumspection; concealment, disguise, policy, fear, unreasoned caution.", keywordsZh: "审慎、周全、隐藏、策略、恐惧、过度谨慎" },
  { number: 10, roman: "X", nameEn: "Wheel of Fortune", nameZh: "命运之轮", sourceMeaningEn: "Destiny, fortune, success, elevation, luck, felicity.", keywordsZh: "命运、机遇、成功、提升、幸运" },
  { number: 11, roman: "XI", nameEn: "Justice", nameZh: "正义", sourceMeaningEn: "Equity, rightness, probity, executive; law, bias, excessive severity.", keywordsZh: "公平、正当、诚信、执行、规则、偏见、严苛" },
  { number: 12, roman: "XII", nameEn: "The Hanged Man", nameZh: "倒吊人", sourceMeaningEn: "Wisdom, circumspection, discernment, trials, sacrifice, intuition.", keywordsZh: "智慧、审慎、辨别、考验、牺牲、直觉" },
  { number: 13, roman: "XIII", nameEn: "Death", nameZh: "死神", sourceMeaningEn: "End, mortality, destruction, corruption.", keywordsZh: "结束、有限性、破除、旧结构的消退；不指向字面死亡" },
  { number: 14, roman: "XIV", nameEn: "Temperance", nameZh: "节制", sourceMeaningEn: "Economy, moderation, frugality, management, accommodation.", keywordsZh: "节制、适度、节约、管理、调和" },
  { number: 15, roman: "XV", nameEn: "The Devil", nameZh: "恶魔", sourceMeaningEn: "Ravage, violence, vehemence, extraordinary efforts, force, fatality.", keywordsZh: "破坏、猛烈、强迫、极端用力、束缚感；不指向超自然实体" },
  { number: 16, roman: "XVI", nameEn: "The Tower", nameZh: "高塔", sourceMeaningEn: "Misery, distress, adversity, calamity, deception, ruin; unforeseen catastrophe.", keywordsZh: "困境、逆境、欺骗、崩塌、突发冲击；不作灾祸预测" },
  { number: 17, roman: "XVII", nameEn: "The Star", nameZh: "星星", sourceMeaningEn: "Loss, privation, abandonment; another reading says hope and bright prospects.", keywordsZh: "失去、匮乏、离开；也包含希望和明朗前景" },
  { number: 18, roman: "XVIII", nameEn: "The Moon", nameZh: "月亮", sourceMeaningEn: "Hidden danger, darkness, deception, error; instability, silence.", keywordsZh: "隐忧、黑暗、误导、错误、不稳定、沉默" },
  { number: 19, roman: "XIX", nameEn: "The Sun", nameZh: "太阳", sourceMeaningEn: "Material happiness, fortunate union, contentment.", keywordsZh: "现实幸福、良好联结、满足" },
  { number: 20, roman: "XX", nameEn: "The Last Judgment", nameZh: "审判", sourceMeaningEn: "Change of position, renewal, outcome; deliberation, decision, sentence.", keywordsZh: "位置改变、更新、结果、审议、决定" },
  { number: 21, roman: "XXI", nameEn: "The World", nameZh: "世界", sourceMeaningEn: "Assured success, recompense, voyage, route, change of place; inertia, fixity, permanence.", keywordsZh: "完成、回报、旅程、路径、迁移；也需留意停滞和固着" },
] as const;

function mulberry32(seed: number): () => number {
  return function () {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomForSeed(seed: number | string | undefined): () => number {
  if (seed === undefined) return Math.random;
  const normalized = typeof seed === "string" ? hashString(seed) : seed >>> 0;
  return mulberry32(normalized);
}

export function tarotCardByNumber(number: number): TarotCard | undefined {
  return MAJOR_ARCANA.find((card) => card.number === number);
}

export function allMajorArcana(): readonly TarotCard[] {
  return MAJOR_ARCANA;
}

export interface TarotCastResult {
  method: "major_arcana_one_card_upright";
  card: TarotCard;
}

export function castTarot(seed?: number | string): TarotCastResult {
  const random = randomForSeed(seed);
  const card = MAJOR_ARCANA[Math.floor(random() * MAJOR_ARCANA.length)];
  if (!card) throw new Error("tarot card selection failed");
  return { method: "major_arcana_one_card_upright", card };
}
