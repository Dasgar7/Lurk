import { describe, it, expect } from 'vitest';
import {
  parseDuckDuckGoHtml,
  decodeDuckDuckGoHref,
  formatSearchSummary,
} from '../server/webSearch';

const SAMPLE_HTML = `
<div class="results">
  <div class="result results_links">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdeveloper.mozilla.org%2Fen-US%2Fdocs%2FWeb%2FAPI%2FPromise&amp;rut=abc123">Promise - JavaScript | MDN</a>
    </h2>
    <a class="result__snippet" href="#">The <b>Promise</b> object represents the eventual completion of an asynchronous operation.</a>
  </div>
  <div class="result results_links">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="https://javascript.info/promise-basics">Promise basics</a>
    </h2>
    <a class="result__snippet" href="#">Imagine you are a singer and fans ask for a song &amp; you promise it.</a>
  </div>
</div>
`;

describe('DuckDuckGo search parsing', () => {
  it('extracts decoded result URLs, titles and snippets', () => {
    const results = parseDuckDuckGoHtml(SAMPLE_HTML);

    expect(results).toHaveLength(2);
    expect(results[0].uri).toBe('https://developer.mozilla.org/en-US/docs/Web/API/Promise');
    expect(results[0].title).toBe('Promise - JavaScript | MDN');
    expect(results[0].snippet).toContain('eventual completion');
    expect(results[1].uri).toBe('https://javascript.info/promise-basics');
    expect(results[1].snippet).toContain('song & you promise it');
  });

  it('decodes redirector and relative hrefs', () => {
    expect(
      decodeDuckDuckGoHref('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs')
    ).toBe('https://example.com/docs');
    expect(decodeDuckDuckGoHref('https://example.com/direct')).toBe(
      'https://example.com/direct'
    );
    expect(decodeDuckDuckGoHref('//duckduckgo.com/y.js?ad=1')).toBe('');
    expect(decodeDuckDuckGoHref('')).toBe('');
  });

  it('respects the result limit and de-duplicates links', () => {
    const html = SAMPLE_HTML + SAMPLE_HTML;
    const results = parseDuckDuckGoHtml(html, 3);
    expect(results).toHaveLength(2);
  });

  it('formats a research summary that the agent can read', () => {
    const summary = formatSearchSummary('js promise', parseDuckDuckGoHtml(SAMPLE_HTML));
    expect(summary).toContain('- Promise - JavaScript | MDN');
    expect(summary).toContain('https://developer.mozilla.org');
    expect(summary.split('\n')).toHaveLength(2);
  });

  it('reports when nothing matched', () => {
    expect(parseDuckDuckGoHtml('<html><body>no results</body></html>')).toEqual([]);
    expect(formatSearchSummary('nothing', [])).toBe(
      'No web results were found for "nothing".'
    );
  });
});
