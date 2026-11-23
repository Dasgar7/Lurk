import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export interface GnxSmithAnswer { reply: string; sources: string[]; confidence: "grounded" | "limited"; }
const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function loadText(filename: string): string {
  // In Render's bundled ESM build, import.meta.url points to /app/dist-server/server.js.
  // The knowledge files are copied alongside the app under /app/server/gnx-smith.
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
  const stop = new Set(["what","does","this","that","with","from","have","your","you","are","the","and","for","how","can","about","tell","know","please","its","is","in","of","to","a","an"]);
  return (value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(t => !stop.has(t));
}
export function answerWithGnxSmith(question: string): GnxSmithAnswer {
  const files = ["identity.md","speaking_guide.md","system_prompt.md"];
  const docs = files.map(name => ({name,text:loadText(name)})).filter(d => d.text.trim());
  const queryTerms = terms(question);
  const scored = docs.flatMap(doc => doc.text.split(/\n(?=#{1,3} )/).map(chunk => {
    const normalized = chunk.toLowerCase();
    const score = queryTerms.reduce((n,term) => n + (normalized.includes(term) ? 1 : 0),0);
    return {chunk:chunk.trim(),score,source:doc.name};
  })).filter(x => x.score>0).sort((a,b)=>b.score-a.score).slice(0,3);
  if (!scored.length) return {reply:"I’m GNX SMITH, an experimental local knowledge assistant. I don’t have a grounded answer to that yet. My current knowledge base contains GNX identity, communication guidelines, and early training examples. Ask me about those, or add more documents to my knowledge base.",sources:[],confidence:"limited"};
  const excerpts=scored.map(x=>x.chunk.replace(/^#+\s*/gm,"").trim()).join("\n\n");
  const concise=excerpts.length>1800?excerpts.slice(0,1800).trimEnd()+"…":excerpts;
  return {reply:concise+"\n\n— Retrieved from GNX SMITH’s local knowledge base.",sources:[...new Set(scored.map(x=>x.source))],confidence:scored[0].score>=2?"grounded":"limited"};
}
