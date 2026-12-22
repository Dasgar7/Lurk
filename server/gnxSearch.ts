/**
 * GNX Search 1.0 - lightweight, keyless web research.
 *
 * Search discovery uses Lurk's DuckDuckGo adapter. Selected public pages are
 * fetched and reduced to readable text so callers can ground answers in
 * source material rather than search-result snippets alone.
 */
import { searchWebWithDuckDuckGo, type WebSearchSource } from "./webSearch";
import { validateUrlForSsrf } from "./ssrf";

export interface GnxSearchSource extends WebSearchSource {
  excerpt: string;
  fetched: boolean;
}

export interface GnxSearchResult {
  engine: "GNX Search 1.0";
  query: string;
  summary: string;
  sources: GnxSearchSource[];
}

const MAX_PAGE_BYTES = 1_000_000;
const MAX_EXCERPT_CHARS = 4200;
const MAX_SOURCES = 4;
const PAGE_TIMEOUT_MS = 7000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))));
}

/** Extract readable page text without executing or interpreting page scripts. */
export function extractGnxSearchPageText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/article|\/section)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_EXCERPT_CHARS);
}

async function readPublicPage(uri: string): Promise<string> {
  const validation = await validateUrlForSsrf(uri);
  if (!validation.allowed || !validation.normalizedUrl) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
  try {
    const response = await fetch(validation.normalizedUrl, {
      method: "GET",
      redirect: "error",
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
        "User-Agent": "GNX-Search/1.0 (+https://lurk-vibe.vercel.app)",
      },
      signal: controller.signal,
    });
    if (!response.ok) return "";
    const type = response.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml\+xml|text\/plain/i.test(type)) return "";
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_PAGE_BYTES) return "";
    const html = await response.text();
    if (new TextEncoder().encode(html).byteLength > MAX_PAGE_BYTES) return "";
    return extractGnxSearchPageText(html);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function cleanWikipediaMarkup(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchWikipediaJson(url: URL): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "GNX-Search/1.0 (https://lurk-vibe.vercel.app)",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Wikipedia API returned HTTP " + response.status + ".");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchWikipedia(query: string): Promise<GnxSearchResult> {
  const normalized = query
    .replace(/^(?:who|what|when|where|which|why|how)\s+(?:(?:is|are|was|were|does|do|did|can|could|would|will)\s+)?/i, "")
    .replace(/\b(?:the|a|an|current|latest)\b/gi, " ")
    .replace(/[?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim() || query;

  const searchUrl = new URL("https://en.wikipedia.org/w/api.php");
  searchUrl.searchParams.set("action", "query");
  searchUrl.searchParams.set("list", "search");
  searchUrl.searchParams.set("srsearch", normalized);
  searchUrl.searchParams.set("srlimit", "5");
  searchUrl.searchParams.set("format", "json");
  searchUrl.searchParams.set("utf8", "1");

  const searchData = await fetchWikipediaJson(searchUrl);
  const hits = Array.isArray(searchData?.query?.search) ? searchData.query.search.slice(0, 5) : [];
  if (!hits.length) throw new Error("Wikipedia returned no matching pages.");

  // Fetch each title separately. This avoids the MediaWiki extracts limit
  // silently returning text for only the first page in a multi-page request.
  const sources: GnxSearchSource[] = await Promise.all(hits.map(async (hit: any) => {
    const title = String(hit.title || "Wikipedia article");
    const extractsUrl = new URL("https://en.wikipedia.org/w/api.php");
    extractsUrl.searchParams.set("action", "query");
    extractsUrl.searchParams.set("prop", "extracts");
    extractsUrl.searchParams.set("explaintext", "1");
    extractsUrl.searchParams.set("exchars", "1200");
    extractsUrl.searchParams.set("exlimit", "1");
    extractsUrl.searchParams.set("titles", title);
    extractsUrl.searchParams.set("format", "json");

    let extract = "";
    try {
      const extractsData = await fetchWikipediaJson(extractsUrl);
      const page = Object.values(extractsData?.query?.pages || {})[0] as { extract?: string } | undefined;
      extract = String(page?.extract || "");
    } catch {
      // The search-result snippet remains available if an article extract fails.
    }

    const uri = "https://en.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/ /g, "_"));
    const snippet = cleanWikipediaMarkup(String(hit.snippet || ""));
    return {
      title,
      uri,
      snippet,
      excerpt: (extract || snippet).slice(0, 1200),
      fetched: Boolean(extract),
    };
  }));

  return {
    engine: "GNX Search 1.0",
    query: normalized,
    summary: sources.map((source, index) =>
      "[Source " + (index + 1) + "] " + source.title + "\nURL: " + source.uri + "\n" + (source.excerpt || "")
    ).join("\n\n"),
    sources,
  };
}

/**
 * Runs a real web search and reads a small number of public source pages.
 * Search results remain useful if a publisher blocks automated page reading.
 */
export async function searchWithGnxSearch(query: string): Promise<GnxSearchResult> {
  const cleanQuery = (query || "").trim().slice(0, 500);
  if (!cleanQuery) throw new Error("A research query is required.");

  const discovery = await searchWebWithDuckDuckGo(cleanQuery);
  const selected = discovery.sources.slice(0, MAX_SOURCES);
  const read = await Promise.all(selected.map(async (source) => {
    const excerpt = await readPublicPage(source.uri);
    return { ...source, excerpt: excerpt || source.snippet || "", fetched: Boolean(excerpt) };
  }));

  const ignored = new Set(["who","what","when","where","which","why","how","many","much","long","old","does","did","is","are","was","were","the","a","an","and","for","from","with","about","into","that","this","these","those","have","has","had","will","would","could","should","please","tell","me","find","search","look","up","current","latest","newest","today","yesterday","news","of"]);
  const terms = (cleanQuery.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((term) => !ignored.has(term));
  const required = Math.min(2, terms.length);
  const relevant = read.filter((source) => {
    if (required === 0) return read.length > 0;
    const sourceText = (source.title + " " + (source.excerpt || "") + " " + (source.snippet || "")).toLowerCase();
    const sourceTerms = new Set(sourceText.match(/[\p{L}\p{N}]{3,}/gu) || []);
    return terms.filter((term) => sourceTerms.has(term)).length >= required;
  });

  const asksWho = /^(?:who|which person)\b/i.test(cleanQuery);
  const orderedRelevant = asksWho
    ? [...relevant].sort((a, b) => {
        const score = (source: GnxSearchSource) =>
          terms.filter((term) => source.title.toLowerCase().includes(term)).length;
        return score(b) - score(a) || a.title.length - b.title.length;
      })
    : relevant;
  const hasReadablePrimary = Boolean(orderedRelevant[0]?.fetched && orderedRelevant[0].excerpt.length > 180);
  if (relevant.length === 0 || !hasReadablePrimary) {
    try {
      const fallback = await searchWikipedia(cleanQuery);
      const fallbackRelevant = fallback.sources.filter((source) => {
        if (required === 0) return true;
        const text = (source.title + " " + (source.excerpt || "")).toLowerCase();
        const words = new Set(text.match(/[\p{L}\p{N}]{3,}/gu) || []);
        return terms.filter((term) => words.has(term)).length >= required;
      });
      if (fallbackRelevant.length > 0) {
        return { ...fallback, sources: fallbackRelevant };
      }
    } catch {
      // Keep the original search result set so the caller can report that
      // it could not verify an answer rather than inventing one.
    }
  }

  const summary = relevant.map((source, index) =>
    "[Source " + (index + 1) + "] " + source.title + "\nURL: " + source.uri + "\n" + source.excerpt
  ).join("\n\n");

  return {
    engine: "GNX Search 1.0",
    query: cleanQuery,
    summary,
    sources: relevant,
  };
}
