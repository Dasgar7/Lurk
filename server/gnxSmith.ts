import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface GnxSmithAnswer {
  reply: string;
  sources: string[];
  confidence: "grounded" | "limited";
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function loadText(filename: string): string {
  const candidates = [
    path.join(moduleDir, "gnx-smith", filename),
    path.join(moduleDir, "..", "server", "gnx-smith", filename),
    path.join(process.cwd(), "server", "gnx-smith", filename),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
    } catch {
      // Try the next known deployment path.
    }
  }
  return "";
}

function terms(value: string): string[] {
  const stop = new Set([
    "what","does","this","that","with","from","have","your","you","are","the",
    "and","for","how","can","about","tell","know","please","its","is","in",
    "of","to","a","an","who","why","when","where","me","my","i","it","do",
    "could","would","should","hey","hello"
  ]);
  return (value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(t => !stop.has(t));
}

function field(doc: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = doc.match(new RegExp("^-\\s*" + escaped + ":\\s*(.+)$", "im"));
  return match?.[1]?.trim() || "";
}

function cleanBullet(line: string): string {
  return line
    .replace(/^\s*[-*]\s*/, "")
    .replace(/^\s*\d+[.)]\s*/, "")
    .replace(/\*\*/g, "")
    .replace(/\`/g, "")
    .trim();
}

function naturalize(lines: string[], question: string): string {
  const useful = lines.map(cleanBullet).filter(line =>
    line.length > 18 &&
    !/^#{1,6}\s/.test(line) &&
    !/^(product|family|role|positioning|not the role|language|tone|preferred wording):/i.test(line)
  );
  const unique = [...new Set(useful)].slice(0, 3);
  if (!unique.length) return "I don’t have enough detail in my notes to answer that confidently yet. If you tell me a little more, I can help narrow it down.";
  const joined = unique.join(" ");
  const lower = question.toLowerCase();
  if (/\b(example|for example|show me)\b/.test(lower)) return "Sure — here’s what I found. " + joined;
  if (/\b(why|how)\b/.test(lower)) return "The key point is this: " + joined;
  return "Here’s what I know: " + joined;
}

export function answerWithGnxSmith(question: string): GnxSmithAnswer {
  const identity = loadText("identity.md");
  const files = ["identity.md", "speaking_guide.md", "system_prompt.md"];
  const docs = files.map(name => ({ name, text: loadText(name) })).filter(d => d.text.trim());
  const q = question.trim();
  const lower = q.toLowerCase();

  if (/^(hi|hey|hello|yo|good morning|good afternoon|good evening)[!. ]*$/i.test(q)) {
    return { reply: "Hey! I’m here and ready to help. What’s on your mind?", sources: [], confidence: "grounded" };
  }
  if (/\b(how are you|how's it going|how is it going|what's up)\b/.test(lower)) {
    return { reply: "I’m here and ready to help. How’s your day going?", sources: [], confidence: "grounded" };
  }
  if (/\b(thanks|thank you|appreciate it)\b/.test(lower)) {
    return { reply: "You’re welcome! Glad I could help.", sources: [], confidence: "grounded" };
  }
  if (/^(bye|goodbye|see you|talk later)[!. ]*$/i.test(q)) {
    return { reply: "See you later!", sources: [], confidence: "grounded" };
  }
  if (/\b(what can you do|what are your capabilities|how can you help)\b/.test(lower)) {
    return { reply: "I can help with everyday questions, explain ideas in simple terms, and work through basic problems using what I’ve learned so far. I’m still an early prototype, so I’ll be upfront when something is beyond my current knowledge.", sources: ["identity.md"], confidence: "grounded" };
  }

  if (/\b(who are you|what are you|introduce yourself|your name|who is gnx smith|what is gnx smith)\b/.test(lower)) {
    const role = field(identity, "Role") || "lightweight everyday assistant";
    const positioning = field(identity, "Positioning") || "quick, clear, dependable help";
    const rolePhrase = role.toLowerCase().replace(/^first /, "");
    return {
      reply: `I’m GNX SMITH, part of the GNX family. I’m a ${rolePhrase}, focused on ${positioning.toLowerCase()}. I’m still an early prototype, so I’ll be honest when I don’t know something.`,
      sources: ["identity.md"],
      confidence: "grounded"
    };
  }

  const queryTerms = terms(q);
  const scoredLines = docs.flatMap(doc => doc.text.split("\n").map(line => {
    const normalized = line.toLowerCase();
    const score = queryTerms.reduce((n, term) => n + (normalized.includes(term) ? 1 : 0), 0);
    return { line: line.trim(), score, source: doc.name };
  })).filter(item => item.score > 0 && item.line.length > 18)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  if (!scoredLines.length) {
    return {
      reply: "I don’t have a solid answer for that in my notes yet. I’d rather be upfront than make something up. You can ask me about GNX SMITH or add more information to my knowledge base.",
      sources: [],
      confidence: "limited"
    };
  }

  const reply = naturalize(scoredLines.map(item => item.line), q);
  return {
    reply,
    sources: [...new Set(scoredLines.map(item => item.source))],
    confidence: scoredLines[0].score >= 2 ? "grounded" : "limited"
  };
}
