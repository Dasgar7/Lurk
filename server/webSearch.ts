import { Buffer } from "node:buffer";

/**
 * Keyless web search fallback.
 *
 * The primary search path uses Gemini's Google Search grounding, which requires
 * a GEMINI_API_KEY. When that key is missing (or the grounded call fails) the
 * agent still needs real search results for its "Searching the web" step, so we
 * query DuckDuckGo's no-JS HTML endpoint and extract the result titles,
 * snippets, and URLs.
 */

const DUCKDUCKGO_ENDPOINT = 'https://html.duckduckgo.com/html/';
const DEFAULT_LIMIT = 5;
const MAX_SUMMARY_CHARS = 1600;

export interface WebSearchSource {
  uri: string;
  title: string;
  snippet?: string;
}

export interface WebSearchResultData {
  summary: string;
  sources: WebSearchSource[];
}

interface ParsedResult {
  uri: string;
  title: string;
  snippet: string;
}

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
  '#x27': "'",
  '#34': '"',
  '#x22': '"',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    const key = entity.toLowerCase();
    if (HTML_ENTITIES[key] !== undefined) return HTML_ENTITIES[key];
    if (key.startsWith('#x')) {
      const code = parseInt(key.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (key.startsWith('#')) {
      const code = parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * DuckDuckGo HTML results link through a redirector. Pull the real target out
 * of the `uddg` query parameter and drop tracking parameters.
 */
export function decodeDuckDuckGoHref(href: string): string {
  const raw = (href || '').trim();
  if (!raw) return '';
  try {
    const normalized = raw.startsWith('//') ? `https:${raw}` : raw;
    const url = new URL(normalized, DUCKDUCKGO_ENDPOINT);
    const target = url.searchParams.get('uddg');
    if (target) return target;
    if (url.hostname.endsWith('duckduckgo.com')) return '';
    return url.toString();
  } catch {
    return '';
  }
}

export function parseDuckDuckGoHtml(
  html: string,
  limit: number = DEFAULT_LIMIT
): ParsedResult[] {
  const results: ParsedResult[] = [];
  const seen = new Set<string>();
  const anchorRe =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const uri = decodeDuckDuckGoHref(match[1]);
    const title = stripTags(match[2]);
    if (!uri || !title || seen.has(uri)) continue;
    seen.add(uri);
    results.push({ uri, title, snippet: '' });
    if (results.length >= limit) break;
  }

  const snippetRe =
    /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let snippetMatch: RegExpExecArray | null;
  let index = 0;
  while ((snippetMatch = snippetRe.exec(html)) !== null && index < results.length) {
    results[index].snippet = stripTags(snippetMatch[1]);
    index += 1;
  }

  return results;
}

export function formatSearchSummary(
  query: string,
  results: ParsedResult[]
): string {
  if (results.length === 0) {
    return `No web results were found for "${query}".`;
  }
  const lines = results.map((result) => {
    const snippet = result.snippet ? `: ${result.snippet}` : '';
    return `- ${result.title}${snippet} (${result.uri})`;
  });
  const joined = lines.join('\n');
  return joined.length > MAX_SUMMARY_CHARS
    ? `${joined.slice(0, MAX_SUMMARY_CHARS)}…`
    : joined;
}

/**
 * Performs a keyless web search with Bing and DuckDuckGo fallback, returning a compact research summary
 * plus the source list the UI renders next to the "Searching the web" step.
 */
async function searchWebWithMdn(query: string, timeoutMs = 5000): Promise<WebSearchResultData> {
  const cleaned = query
    .replace(/\bMDN\b/gi, " ")
    .replace(/\b(documentation|docs|about|summarize|when|to|use|it|search|the web|for)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL("https://developer.mozilla.org/api/v1/search");
    url.searchParams.set("q", cleaned || query);
    url.searchParams.set("locale", "en-US");
    const response = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; GNXSearch/1.0; +https://lurk-vibe.vercel.app)",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("MDN search failed with HTTP " + response.status + ".");
    const payload = await response.json() as {
      documents?: Array<{ mdn_url?: string; title?: string; summary?: string }>;
    };
    const results: ParsedResult[] = (payload.documents || [])
      .filter((doc) => typeof doc.mdn_url === "string" && typeof doc.title === "string")
      .slice(0, DEFAULT_LIMIT)
      .map((doc) => ({
        uri: doc.mdn_url!.startsWith("http")
          ? doc.mdn_url!
          : "https://developer.mozilla.org" + doc.mdn_url,
        title: stripTags(doc.title!),
        snippet: typeof doc.summary === "string" ? stripTags(doc.summary) : "",
      }));
    if (!results.length) throw new Error("MDN search returned no matching documentation.");
    return {
      summary: formatSearchSummary(cleaned || query, results),
      sources: results.map(({ uri, title, snippet }) => ({ uri, title, snippet })),
    };
  } finally {
    clearTimeout(timer);
  }
}

function decodeBingHref(href: string): string {
  const raw = decodeEntities((href || "").trim());
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const encoded = url.searchParams.get("u");
    if (encoded?.startsWith("a1")) {
      const target = Buffer.from(encoded.slice(2), "base64").toString("utf8");
      if (/^https?:\/\//i.test(target)) return target;
    }
    if (url.hostname.endsWith("bing.com")) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function parseBingHtml(html: string, limit = DEFAULT_LIMIT): ParsedResult[] {
  const results: ParsedResult[] = [];
  const seen = new Set<string>();
  const itemRe = /<li\b[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let item: RegExpExecArray | null;
  while ((item = itemRe.exec(html)) !== null && results.length < limit) {
    const block = item[1];
    const titleMatch = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h2>/i);
    if (!titleMatch) continue;
    const uri = decodeBingHref(titleMatch[1]);
    const title = stripTags(titleMatch[2]);
    if (!uri || !title || seen.has(uri)) continue;
    seen.add(uri);
    const snippetMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    results.push({ uri, title, snippet: snippetMatch ? stripTags(snippetMatch[1]) : "" });
  }
  return results;
}

async function searchWebWithBing(query: string, timeoutMs = 6500): Promise<WebSearchResultData> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL("https://www.bing.com/search");
    url.searchParams.set("q", query);
    url.searchParams.set("count", "10");
    url.searchParams.set("mkt", "en-US");
    url.searchParams.set("cc", "US");
    url.searchParams.set("setlang", "en-US");
    url.searchParams.set("form", "QBLH");
    const response = await fetch(url.toString(), {
      method: "GET",
      redirect: "follow",
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; GNXSearch/1.0; +https://lurk-vibe.vercel.app)",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Bing search failed with HTTP " + response.status + ".");
    const results = parseBingHtml(await response.text());
    if (!results.length) throw new Error("Bing search returned no parseable results.");
    return {
      summary: formatSearchSummary(query, results),
      sources: results.map(({ uri, title, snippet }) => ({ uri, title, snippet })),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchWebWithDuckDuckGo(
  query: string,
  timeoutMs = 9000
): Promise<WebSearchResultData> {
  const trimmedQuery = (query || '').trim();
  if (!trimmedQuery) {
    throw new Error('A search query is required.');
  }
  const searchQuery =
    trimmedQuery
      .replace(/^(?:please\s+)?(?:search(?:\s+the\s+web)?|look\s+up|find|research)\s+(?:for\s+)?/i, "")
      .replace(/^(?:who|what|when|where|which|why|how)\s+(?:(?:is|are|was|were|does|do|did|can|could|would|will)\s+)?/i, "")
      .replace(/^(?:is|are|was|were|does|do|did)\s+/i, "")
      .replace(/\b(?:the|a|an|current)\b/gi, " ")
      .replace(/\b(?:summarize|summary|explain|tell\s+me|what\s+are|what\s+is|give\s+me|main\s+changes|in\s+detail|briefly)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim() || trimmedQuery;

  if (/\b(mdn|mozilla)\b/i.test(trimmedQuery)) {
    try {
      return await searchWebWithMdn(trimmedQuery);
    } catch {
      // Continue with general web search when MDN has no relevant result.
    }
  }

  try {
    return await searchWebWithBing(searchQuery, Math.min(timeoutMs, 6500));
  } catch {
    // Use the DuckDuckGo adapter if Bing is unavailable.
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = new URLSearchParams({ q: searchQuery, kl: 'wt-wt' });
    let response: globalThis.Response;
    try {
      response = await fetch(DUCKDUCKGO_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'text/html',
          'User-Agent':
            'Mozilla/5.0 (compatible; LurkAgent/1.0; +https://github.com/Dasgar7/Lurk)',
        },
        body: body.toString(),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      const reason =
        controller.signal.aborted
          ? `timed out after ${Math.round(timeoutMs / 1000)}s`
          : fetchErr instanceof Error
          ? fetchErr.message
          : String(fetchErr);
      throw new Error(
        `Could not reach the web search provider (${reason}). Add a GEMINI_API_KEY to enable grounded Google search.`
      );
    }

    if (!response.ok) {
      throw new Error(`Web search failed with HTTP ${response.status}.`);
    }

    const html = await response.text();
    const results = parseDuckDuckGoHtml(html);
    if (results.length === 0) {
      throw new Error(`Web search returned no results for "${searchQuery}".`);
    }
    return {
      summary: formatSearchSummary(searchQuery, results),
      sources: results.map((result) => ({
        uri: result.uri,
        title: result.title,
        snippet: result.snippet,
      })),
    };
  } finally {
    clearTimeout(timer);
  }
}
