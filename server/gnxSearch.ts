/**
 * GNX Search 1.0 — lightweight, keyless web research.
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
    return { ...source, excerpt: excerpt || discovery.summary.slice(0, 900), fetched: Boolean(excerpt) };
  }));

  const summary = read.map((source, index) =>
    `[Source ${index + 1}] ${source.title}\nURL: ${source.uri}\n${source.excerpt}`
  ).join("\n\n");

  return {
    engine: "GNX Search 1.0",
    query: cleanQuery,
    summary,
    sources: read,
  };
}
