import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

export interface GnxSmithAnswer { reply: string; sources: string[]; confidence: "grounded" | "limited"; toolsUsed?: string[]; needsSearch?: boolean; searchQuery?: string; }

interface ConversationExample { question: string; answer: string; }

let cachedConversationExamples: ConversationExample[] | null = null;

function runtimeDirectory(): string {
  return typeof __dirname === "string" ? __dirname : process.cwd();
}

function loadText(filename: string): string {
  const moduleDir = runtimeDirectory();
  const candidates = [path.join(moduleDir, "gnx-smith", filename), path.join(moduleDir, "..", "server", "gnx-smith", filename), path.join(process.cwd(), "server", "gnx-smith", filename)];
  for (const file of candidates) { try { if (fs.existsSync(file)) return fs.readFileSync(file, "utf8"); } catch {} }
  return "";
}

function terms(value: string): string[] {
  return (value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter((t) => !new Set(["what","does","this","that","with","from","have","your","you","are","the","and","for","how","can","about","tell","know","please","its","is","in","of","to","a","an"]).has(t));
}

/** Safely evaluate a plain arithmetic question without eval/Function or a model call. */
export function calculateGnxSmithArithmetic(question: string): string | null {
  if (typeof question !== "string" || question.length > 180) return null;
  const percentOf = question.match(/(?:what\s+is\s+)?(-?\d+(?:\.\d+)?)\s*%\s+of\s+(-?\d+(?:\.\d+)?)/i);
  if (percentOf) {
    const result = Number(percentOf[1]) / 100 * Number(percentOf[2]);
    return Number.isFinite(result) && Math.abs(result) <= 1e15 ? String(Number(result.toPrecision(12))) : null;
  }
  const whatPercent = question.match(/(-?\d+(?:\.\d+)?)\s+is\s+what\s+percent\s+of\s+(-?\d+(?:\.\d+)?)/i);
  if (whatPercent && Number(whatPercent[2]) !== 0) {
    const result = Number(whatPercent[1]) / Number(whatPercent[2]) * 100;
    return Number.isFinite(result) ? `${Number(result.toPrecision(12))}%` : null;
  }
  let expression = question.trim().replace(/[?=.!]+$/g, "").trim();
  const prefix = /^(?:(?:what\s+(?:will\s+be|is)|calculate|compute|solve|evaluate)\s+)/i;
  expression = expression.replace(prefix, "").trim();
  if (!expression || !/^[\d\s()+*/%.-]+$/.test(expression)) return null;
  if (!/[+*/%]|(?<!^)-/.test(expression)) return null;

  const tokens = expression.match(/\d+(?:\.\d+)?|[()+*/%-]/g) || [];
  if (tokens.length > 64 || tokens.join("") !== expression.replace(/\s+/g, "")) return null;
  let index = 0;
  const peek = () => tokens[index];
  const consume = () => tokens[index++];
  const primary = (): number => {
    const token = consume();
    if (token === "+") return primary();
    if (token === "-") return -primary();
    if (token === "(") {
      const value = sum();
      if (consume() !== ")") throw new Error("Missing closing parenthesis");
      return value;
    }
    if (!token || !/^\d+(?:\.\d+)?$/.test(token)) throw new Error("Expected a number");
    const value = Number(token);
    if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error("Number out of range");
    return value;
  };
  const product = (): number => {
    let value = primary();
    while (["*", "/", "%"].includes(peek() || "")) {
      const op = consume();
      const right = primary();
      if ((op === "/" || op === "%") && right === 0) throw new Error("Division by zero");
      value = op === "*" ? value * right : op === "/" ? value / right : value % right;
      if (!Number.isFinite(value) || Math.abs(value) > 1e15) throw new Error("Result out of range");
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = product();
      value = op === "+" ? value + right : value - right;
      if (!Number.isFinite(value) || Math.abs(value) > 1e15) throw new Error("Result out of range");
    }
    return value;
  };
  try {
    const result = sum();
    if (index !== tokens.length) return null;
    if (Number.isInteger(result)) return String(result);
    return String(Number(result.toPrecision(12)));
  } catch {
    return null;
  }
}


/** Deterministic offline conversions for common everyday units. */
export function convertGnxSmithUnits(question: string): string | null {
  if (typeof question !== "string" || question.length > 120) return null;
  const match = question.trim().match(/^(?:please\s+)?(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*([a-z°]+)\s+(?:to|into)\s+([a-z°]+)\s*[?.!]*$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const from = match[2].toLowerCase();
  const to = match[3].toLowerCase();
  if (!Number.isFinite(amount) || Math.abs(amount) > 1e12) return null;
  const aliases: Record<string, string> = {
    m: "m", meter: "m", meters: "m", metre: "m", metres: "m",
    km: "km", kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km",
    cm: "cm", centimeter: "cm", centimeters: "cm", mm: "mm", millimeter: "mm", millimeters: "mm",
    mi: "mi", mile: "mi", miles: "mi", ft: "ft", foot: "ft", feet: "ft", in: "in", inch: "in", inches: "in",
    kg: "kg", kilogram: "kg", kilograms: "kg", g: "g", gram: "g", grams: "g", lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
    c: "c", "°c": "c", celsius: "c", f: "f", "°f": "f", fahrenheit: "f",
    l: "l", liter: "l", liters: "l", litre: "l", litres: "l", ml: "ml", milliliter: "ml", milliliters: "ml",
  };
  const source = aliases[from];
  const target = aliases[to];
  if (!source || !target || source === target) return null;
  const dimensions: Record<string, { group: string; factor: number }> = {
    m: { group: "length", factor: 1 }, km: { group: "length", factor: 1000 }, cm: { group: "length", factor: 0.01 }, mm: { group: "length", factor: 0.001 }, mi: { group: "length", factor: 1609.344 }, ft: { group: "length", factor: 0.3048 }, in: { group: "length", factor: 0.0254 },
    kg: { group: "mass", factor: 1 }, g: { group: "mass", factor: 0.001 }, lb: { group: "mass", factor: 0.45359237 },
    l: { group: "volume", factor: 1 }, ml: { group: "volume", factor: 0.001 },
    c: { group: "temperature", factor: 1 }, f: { group: "temperature", factor: 1 },
  };
  if (dimensions[source].group !== dimensions[target].group) return null;
  let result: number;
  if (source === "c" && target === "f") result = amount * 9 / 5 + 32;
  else if (source === "f" && target === "c") result = (amount - 32) * 5 / 9;
  else result = amount * dimensions[source].factor / dimensions[target].factor;
  if (!Number.isFinite(result) || Math.abs(result) > 1e15) return null;
  const rounded = Number(result.toPrecision(10));
  const symbols: Record<string, string> = { m: "m", km: "km", cm: "cm", mm: "mm", mi: "mi", ft: "ft", in: "in", kg: "kg", g: "g", lb: "lb", l: "L", ml: "mL", c: "°C", f: "°F" };
  return `${amount} ${symbols[source]} = ${rounded} ${symbols[target]}`;
}

const STOP_WORDS = new Set(["what","does","this","that","with","from","have","your","you","are","the","and","for","how","can","about","tell","know","please","its","is","in","of","to","a","an","i","me","my","it","do","we","they","he","she","was","were","be","as","at","by","or","if","when","why","who","which","would","could","should","will","just","explain","simple","simply","short","briefly","answer","give","make","show","help","need","define","definition","mean","means","purpose","used","use","work","works","different","difference","would","could","should","please","status","statuses"]);

function normalizeToken(token: string): string {
  if (token.length > 5 && token.endsWith("ies")) return token.slice(0, -3) + "y";
  if (token.length > 4 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function tokenize(value: string): string[] {
  return (value.toLocaleLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]{2,}/gu) || [])
    .map(normalizeToken)
    .filter((token) => !STOP_WORDS.has(token));
}

function loadConversationExamples(): ConversationExample[] {
  if (cachedConversationExamples) return cachedConversationExamples;
  const moduleDir = runtimeDirectory();
  const candidates = [
    path.join(moduleDir, "gnx-smith", "train.jsonl.gz"),
    path.join(moduleDir, "..", "server", "gnx-smith", "train.jsonl.gz"),
    path.join(process.cwd(), "server", "gnx-smith", "train.jsonl.gz"),
    path.join(moduleDir, "gnx-smith", "train.jsonl"),
    path.join(moduleDir, "..", "server", "gnx-smith", "train.jsonl"),
    path.join(process.cwd(), "server", "gnx-smith", "train.jsonl"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const corpus = file.endsWith(".gz") ? gunzipSync(fs.readFileSync(file)).toString("utf8") : fs.readFileSync(file, "utf8");
      cachedConversationExamples = corpus.split(/\r?\n/).filter(Boolean).flatMap((line) => {
        try {
          const messages = JSON.parse(line)?.messages;
          const user = messages?.findLast((item: any) => item?.role === "user")?.content;
          const assistant = messages?.findLast((item: any) => item?.role === "assistant")?.content;
          return typeof user === "string" && typeof assistant === "string" ? [{ question: user, answer: assistant }] : [];
        } catch { return []; }
      });
      return cachedConversationExamples;
    } catch { /* Try the next runtime-relative path. */ }
  }
  cachedConversationExamples = [];
  return cachedConversationExamples;
}

function retrieveExample(question: string): ConversationExample | null {
  const examples = loadConversationExamples();
  const normalize = (value: string) => value.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const normalizedQuery = normalize(question);
  const exact = examples.find((example) => normalize(example.question) === normalizedQuery);
  if (exact) return exact;
  let queryTokens = tokenize(question);
  // Context words in common technical phrasing should not outweigh the core concept.
  if (queryTokens.includes("rest") && queryTokens.includes("api")) queryTokens = queryTokens.filter((token) => token !== "api");
  if (queryTokens.includes("pull") && queryTokens.includes("request")) queryTokens = queryTokens.filter((token) => token !== "github");
  if (!queryTokens.length) return null;
  const docs = examples.map((example) => ({ ...example, tokens: tokenize(example.question) }));
  const documentFrequency = new Map<string, number>();
  for (const doc of docs) for (const token of new Set(doc.tokens)) documentFrequency.set(token, (documentFrequency.get(token) || 0) + 1);
  const idf = (token: string) => Math.log(1 + (docs.length - (documentFrequency.get(token) || 0) + 0.5) / ((documentFrequency.get(token) || 0) + 0.5));
  const querySet = new Set(queryTokens);
  const ranked = docs.map((doc) => {
    const docSet = new Set(doc.tokens);
    let overlap = 0;
    let queryWeight = 0;
    let docWeight = 0;
    for (const token of querySet) {
      const weight = idf(token);
      queryWeight += weight;
      if (docSet.has(token)) overlap += weight;
    }
    for (const token of docSet) docWeight += idf(token);
    const coverage = queryWeight ? overlap / queryWeight : 0;
    const precision = docWeight ? overlap / docWeight : 0;
    const dice = precision + coverage ? (2 * precision * coverage) / (precision + coverage) : 0;
    const normalizedQuery = question.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const normalizedDoc = doc.question.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const exact = normalizedQuery === normalizedDoc;
    const phraseBonus = normalizedQuery.includes(normalizedDoc) || normalizedDoc.includes(normalizedQuery) ? 0.12 : 0;
    return { doc, coverage, score: exact ? 1 : Math.min(1, dice + phraseBonus) };
  }).sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const runnerUp = ranked[1];
  if (!best || best.score < 0.48 || best.coverage < 0.62) return null;
  if (runnerUp && best.score - runnerUp.score < 0.045 && best.score < 0.9 && best.coverage < 0.95) return null;
  return { question: best.doc.question, answer: best.doc.answer };
}

export function getGnxSmithSystemPrompt(): string {
  return loadText("system_prompt.md");
}

/** Handle short social greetings before knowledge retrieval or model fallback. */
export function isGnxSmithGreeting(message: string): boolean {
  if (typeof message !== "string") return false;
  const normalized = message.trim().toLocaleLowerCase().replace(/[.!?,…]+$/g, "").replace(/\s+/g, " ");
  return /^(?:hi|hey|hello|hiya|howdy)(?:\s+(?:there|smith|zen))?$/.test(normalized)
    || /^(?:good morning|good afternoon|good evening)(?:\s+smith)?$/.test(normalized);
}

function normalizeConversationText(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[.!?,…]+$/g, "").replace(/\s+/g, " ");
}

/** Casual conversation should stay local and must not trigger web research. */
function answerGnxSmithSmallTalk(message: string): string | null {
  const value = normalizeConversationText(message);
  if (isGnxSmithGreeting(message)) return "Hey! Good to hear from you. What’s on your mind?";
  if (/^(?:how are you|how're you|how are things|how's it going|how is it going)$/.test(value)) {
    return "I’m doing well and ready to chat. How are things going with you?";
  }
  if (/^(?:what's up|whats up|sup|what are you doing)$/.test(value)) {
    return "Not much — I’m here and ready to talk. What’s happening?";
  }
  if (/^(?:thanks|thank you|thx|ty)$/.test(value)) return "You’re welcome!";
  if (/^(?:bye|goodbye|see you|see ya|talk later)$/.test(value)) return "See you later!";
  if (/^(?:can we talk|let's talk|lets talk|i want to talk)$/.test(value)) {
    return "Of course. What’s on your mind?";
  }
  if (/^(?:i'm bored|im bored|i am bored)$/.test(value)) {
    return "We can chat, brainstorm an idea, or play a quick word game. What sounds good?";
  }
  if (/^(?:lol|lmao|haha+|😂+|💀+)$/.test(value)) return "😄";
  if (/^(?:i'm frustrated|im frustrated|i am frustrated|this is frustrating)$/.test(value)) {
    return "That sounds frustrating. Want to tell me what happened?";
  }
  if (/^(?:what do you think|what's your opinion|whats your opinion)$/.test(value)) {
    return "I can give you my take. What are we discussing?";
  }
  if (/^(?:i am|i'm|im) (?:building|making|creating|working on)\b/.test(value)) {
    if (/\bwhat do you think\b/.test(value)) {
      return "That sounds exciting! Building something of your own is a great way to learn. What are you making?";
    }
    return "Nice! What are you working on?";
  }
  if (/^(?:i am|i'm|im) (?:happy|excited|proud|curious|tired|nervous|worried)(?:\b.*)?$/.test(value)) {
    return "I’m glad you told me. What’s been going on?";
  }
  if (/^(?:i had|i've had|ive had) a (?:great|good|rough|bad|long) day/.test(value)) {
    return "Sounds like it’s been a day. What happened?";
  }
  if (/^(?:i like|i love|i enjoy) (.+)$/.test(value)) {
    return "Nice! What do you like most about it?";
  }
  return null;
}

/** Decide whether an unknown request is asking for facts rather than conversation or creation. */
export function shouldGnxSmithSearch(message: string): boolean {
  const value = message.trim();
  if (!value || answerGnxSmithSmallTalk(value) !== null) return false;
  // Opinion prompts and personal updates are conversation, even if they
  // contain words such as "today" or "current" in passing.
  if (/\bwhat do you think\b|\bwhat'?s your opinion\b/i.test(value)) return false;
  if (/\b(search|look\s*up|research|browse|check online|find out)\b/i.test(value)) return true;
  if (/\b(latest|newest|current|news|weather|forecast|price|stock|score|release date|released|version|changelog|documentation|api reference)\b/i.test(value)) return true;
  if (/^(?:who|when|where|which|what|how many|how much|how long|how old|what happened|what does|what is|what are|why|is|are|was|were|does|do|did)\b/i.test(value)) return true;
  if (/^(?:tell me about|explain|define|what does .+ mean)\b/i.test(value)) return true;
  return false;
}

function buildContextualSearchQuery(question: string, history: Array<{ role: string; content: string }>): string {
  const previousUser = [...history].reverse().find((item) => item.role === "user" && item.content.trim());
  if (!previousUser) return question;
  const followUp = /^(?:and|what about|how about|why|when|where|which one|the same|that|it|they|those|these|there|then|what if)\b/i.test(question.trim())
    || (question.trim().length < 48 && /\b(it|that|they|those|these|there|one|same|more|also)\b/i.test(question));
  return followUp ? previousUser.content.trim() + "\nFollow-up: " + question.trim() : question;
}

export function answerWithGnxSmith(
  question: string,
  history: Array<{ role: string; content: string }> = []
): GnxSmithAnswer {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    return { reply: "I’m here. What would you like to talk about?", sources: [], confidence: "grounded" };
  }

  if (isGnxSmithGreeting(cleanQuestion)) {
    return { reply: "Hi! How can I help you today?", sources: [], confidence: "grounded", toolsUsed: ["greeting"] };
  }
  const smallTalk = answerGnxSmithSmallTalk(cleanQuestion);
  if (smallTalk) {
    return { reply: smallTalk, sources: [], confidence: "grounded", toolsUsed: ["conversation"] };
  }

  const contextualQuestion = buildContextualSearchQuery(
    cleanQuestion,
    history.filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string").slice(-12)
  );
  const prompt = cleanQuestion.replace(/^(?:hey|hi|hello|hiya|howdy)[,\s!]+/i, "").trim() || cleanQuestion;
  const calculation = calculateGnxSmithArithmetic(prompt);
  if (calculation !== null) {
    return { reply: calculation, sources: [], confidence: "grounded", toolsUsed: ["calculator"] };
  }
  const conversion = convertGnxSmithUnits(prompt);
  if (conversion !== null) {
    return { reply: conversion, sources: [], confidence: "grounded", toolsUsed: ["unit_converter"] };
  }

  const example = retrieveExample(prompt) || retrieveExample(contextualQuestion);
  if (example) {
    return {
      reply: example.answer,
      sources: ["train.jsonl"],
      confidence: "grounded",
      toolsUsed: ["knowledge_retrieval"],
    };
  }

  if (shouldGnxSmithSearch(cleanQuestion)) {
    return {
      reply: "",
      sources: [],
      confidence: "limited",
      needsSearch: true,
      searchQuery: contextualQuestion,
    };
  }

  return {
    reply: "I’m here to chat. Tell me a little more about what you mean, and I’ll do my best with what I know.",
    sources: [],
    confidence: "limited",
    toolsUsed: ["conversation"],
  };
}
