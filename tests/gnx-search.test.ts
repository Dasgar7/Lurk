import { describe, expect, it } from "vitest";
import { extractGnxSearchPageText } from "../server/gnxSearch";

describe("GNX Search 1.0 page extraction", () => {
  it("extracts readable text and removes scripts, styles, and navigation", () => {
    const text = extractGnxSearchPageText(`
      <html><head><style>.hidden{display:none}</style></head>
      <body><nav>Menu Home</nav><main><h1>Promises</h1>
      <p>A Promise represents a future value &amp; completion.</p>
      <script>stealSecrets()</script></main><footer>Copyright</footer></body></html>
    `);
    expect(text).toContain("Promises");
    expect(text).toContain("future value & completion");
    expect(text).not.toContain("stealSecrets");
    expect(text).not.toContain("Copyright");
    expect(text).not.toContain("Menu Home");
  });

  it("bounds extracted page text", () => {
    expect(extractGnxSearchPageText("<p>" + "a".repeat(6000) + "</p>")).toHaveLength(4200);
  });

  it("handles malformed or empty markup", () => {
    expect(extractGnxSearchPageText("")).toBe("");
    expect(extractGnxSearchPageText("<h2>Unclosed heading")).toBe("Unclosed heading");
  });
});
