import { describe, expect, it } from "vitest";
import { validateGeneratedImage } from "../server/imageValidation";

const ONE_PIXEL_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8x8AAAAASUVORK5CYII=";

describe("GNX PAL generated image validation", () => {
  it("accepts a real PNG payload and normalizes its MIME type", () => {
    const result = validateGeneratedImage(ONE_PIXEL_PNG, "image/jpeg", 1024);
    expect(result.mimeType).toBe("image/png");
    expect(result.byteLength).toBeGreaterThan(0);
  });

  it("rejects SVG placeholders", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString("base64");
    expect(() => validateGeneratedImage(svg, "image/svg+xml", 1024)).toThrow(/not a supported raster image/);
  });

  it("rejects malformed base64", () => {
    expect(() => validateGeneratedImage("not base64!", "image/png", 1024)).toThrow(/malformed base64/);
  });

  it("rejects empty payloads", () => {
    expect(() => validateGeneratedImage("", "image/png", 1024)).toThrow(/empty image payload/);
  });

  it("rejects files over the configured limit", () => {
    expect(() => validateGeneratedImage(ONE_PIXEL_PNG, "image/png", 8)).toThrow(/exceeds the asset size limit/);
  });

  it("rejects arbitrary binary and text data", () => {
    const text = Buffer.from("provider error: quota exceeded").toString("base64");
    expect(() => validateGeneratedImage(text, "image/png", 1024)).toThrow(/not a supported raster image/);
  });
});
