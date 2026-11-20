import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { chromium, Browser } from "playwright";

export interface RenderVerifyFile {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
  mimeType?: string;
}

export interface RenderVerifyResult {
  ok: boolean;
  /** True when the page produced no meaningful pixels (empty or single-colour). */
  blank: boolean;
  /** True when the frame is essentially black (the classic broken-game canvas). */
  blackFrame: boolean;
  uniqueColors: number;
  luminanceMean: number;
  luminanceVariance: number;
  /** Fraction of sampled pixels darker than 8% luminance. */
  darkRatio: number;
  canvasCount: number;
  webglAvailable: boolean;
  consoleErrors: string[];
  pageErrors: string[];
  screenshot?: string;
  screenshotMime?: string;
  reason?: string;
  durationMs: number;
  /** Set when the browser itself could not run (no chromium installed, etc.). */
  unavailable?: boolean;
}

/** Result used when render verification is intentionally not run. */
export function skippedRenderResult(reason: string): RenderVerifyResult {
  return {
    ok: false,
    blank: false,
    blackFrame: false,
    uniqueColors: 0,
    luminanceMean: 0,
    luminanceVariance: 0,
    darkRatio: 1,
    canvasCount: 0,
    webglAvailable: false,
    consoleErrors: [],
    pageErrors: [],
    reason,
    durationMs: 0,
    unavailable: true,
  };
}

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function chromiumCandidates(): string[] {
  const out: string[] = [];
  const fromEnv = (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || "").trim();
  if (fromEnv) out.push(fromEnv);
  const known = [
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
    "/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell",
    "/ms-playwright/chromium-1248/chrome-linux/chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  out.push(...known);
  try {
    if (fs.existsSync("/ms-playwright")) {
      for (const entry of fs.readdirSync("/ms-playwright")) {
        out.unshift(
          path.join(
            "/ms-playwright",
            entry,
            "chrome-headless-shell-linux64",
            "chrome-headless-shell"
          )
        );
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

async function launchBrowser(): Promise<Browser> {
  let executablePath: string | undefined;
  for (const candidate of chromiumCandidates()) {
    if (candidate && fs.existsSync(candidate)) {
      executablePath = candidate;
      break;
    }
  }
  return chromium.launch({
    headless: true,
    executablePath,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-zygote",
      "--disable-gpu",
      "--use-gl=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
}

function normalizePath(p: string): string {
  return p.replace(/^\.?\//, "").replace(/\\/g, "/");
}

/**
 * Writes the built project into a throwaway directory, serves it over a local
 * HTTP server, and loads it in headless Chromium to prove that something
 * actually renders. Detects blank pages and black-frame canvases (the failure
 * mode that made 3D builds look "finished" while showing nothing).
 */
export async function verifyRenderedProject(
  files: RenderVerifyFile[],
  opts?: { timeoutMs?: number; viewport?: { width: number; height: number } }
): Promise<RenderVerifyResult> {
  const startedAt = Date.now();
  const base: RenderVerifyResult = {
    ok: false,
    blank: false,
    blackFrame: false,
    uniqueColors: 0,
    luminanceMean: 0,
    luminanceVariance: 0,
    darkRatio: 1,
    canvasCount: 0,
    webglAvailable: false,
    consoleErrors: [],
    pageErrors: [],
    durationMs: 0,
  };

  const htmlEntry = files.find((f) => /(^|\/)index\.html?$/i.test(f.path));
  if (!htmlEntry) {
    return {
      ...base,
      reason: "No index.html entry file was produced.",
      durationMs: Date.now() - startedAt,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lurk-render-"));
  const server = http.createServer((req, res) => {
    const requested = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = normalizePath(requested === "/" ? "index.html" : requested);
    const target = path.join(tmpDir, rel);
    if (!target.startsWith(tmpDir)) {
      res.statusCode = 403;
      res.end("forbidden");
      return;
    }
    let filePath = target;
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(target, "index.html");
    }
    if (!fs.existsSync(filePath)) {
      // SPA fallback
      filePath = path.join(tmpDir, normalizePath(htmlEntry.path));
      if (!fs.existsSync(filePath)) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.end(fs.readFileSync(filePath));
  });

  let browser: Browser | null = null;
  const timeoutMs = opts?.timeoutMs ?? 15000;

  try {
    for (const file of files) {
      const rel = normalizePath(file.path);
      const target = path.join(tmpDir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (file.encoding === "base64") {
        fs.writeFileSync(target, Buffer.from(file.content, "base64"));
      } else {
        fs.writeFileSync(target, file.content, "utf8");
      }
    }

    const port: number = await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });

    try {
      browser = await launchBrowser();
    } catch (launchErr) {
      return {
        ...base,
        unavailable: true,
        reason:
          "Headless Chromium is not available in this environment: " +
          (launchErr instanceof Error ? launchErr.message : String(launchErr)),
        durationMs: Date.now() - startedAt,
      };
    }

    const context = await browser.newContext({
      viewport: opts?.viewport || { width: 1024, height: 640 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text().trim();
        if (text) consoleErrors.push(text.slice(0, 400));
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err && err.message ? err.message : err).slice(0, 400));
    });

    const entryUrl = `http://127.0.0.1:${port}/${normalizePath(htmlEntry.path)}`;
    await page.goto(entryUrl, { waitUntil: "load", timeout: timeoutMs });
    // Give canvases/animations a moment to paint their first real frame.
    await page.waitForTimeout(1200);

    const canvasInfo = await page
      .evaluate(() => {
        const canvases = Array.from(document.querySelectorAll("canvas"));
        let webgl = false;
        for (const c of canvases) {
          try {
            const ctx =
              (c as HTMLCanvasElement).getContext("webgl2") ||
              (c as HTMLCanvasElement).getContext("webgl") ||
              (c as HTMLCanvasElement).getContext("experimental-webgl");
            if (ctx) {
              webgl = true;
              break;
            }
          } catch {
            /* ignore */
          }
        }
        return { canvasCount: canvases.length, webglAvailable: webgl };
      })
      .catch(() => ({ canvasCount: 0, webglAvailable: false }));

    const shot = await page.screenshot({ type: "png", timeout: 8000 });
    const screenshotBase64 = shot.toString("base64");

    // Decode + analyse the screenshot inside the page itself (canvas 2D).
    const stats = await page
      .evaluate(async (b64: string) => {
        const img = new Image();
        img.src = "data:image/png;base64," + b64;
        await img.decode();
        const w = 80;
        const h = 50;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const colors = new Set<number>();
        let sum = 0;
        let sumSq = 0;
        let dark = 0;
        const total = w * h;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          sum += lum;
          sumSq += lum * lum;
          if (lum < 20) dark++;
        }
        const mean = sum / total;
        const variance = Math.max(0, sumSq / total - mean * mean);
        return {
          uniqueColors: colors.size,
          luminanceMean: Math.round(mean * 100) / 100,
          luminanceVariance: Math.round(variance * 100) / 100,
          darkRatio: Math.round((dark / total) * 1000) / 1000,
        };
      }, screenshotBase64)
      .catch(() => null);

    const uniqueColors = stats?.uniqueColors ?? 0;
    const luminanceMean = stats?.luminanceMean ?? 0;
    const luminanceVariance = stats?.luminanceVariance ?? 0;
    const darkRatio = stats?.darkRatio ?? 1;

    const blank = uniqueColors <= 2 && luminanceVariance < 1;
    const blackFrame =
      !blank && luminanceMean < 12 && darkRatio > 0.97 && uniqueColors < 24;

    const blockingErrors = pageErrors.slice(0, 6);
    const ok = !blank && !blackFrame && blockingErrors.length === 0;

    let reason: string | undefined;
    if (blank) {
      reason =
        "The page rendered a single flat colour — nothing visible was painted.";
    } else if (blackFrame) {
      reason = `The frame is almost entirely black (mean luminance ${luminanceMean}, ${Math.round(
        darkRatio * 100
      )}% dark pixels) — the canvas likely failed before drawing.`;
    } else if (blockingErrors.length > 0) {
      reason = `Uncaught runtime error: ${blockingErrors[0]}`;
    }

    if (!ok) {
      if (canvasInfo.canvasCount > 0 && !canvasInfo.webglAvailable) {
        reason = `${reason || "Canvas did not render."} WebGL is unavailable in this browser, so a WebGL-only game cannot draw.`;
      }
      if (consoleErrors.length > 0) {
        reason = `${reason || "The page reported errors."} Console: ${consoleErrors
          .slice(0, 2)
          .join(" | ")}`;
      }
    }

    return {
      ok,
      blank,
      blackFrame,
      uniqueColors,
      luminanceMean,
      luminanceVariance,
      darkRatio,
      canvasCount: canvasInfo.canvasCount,
      webglAvailable: canvasInfo.webglAvailable,
      consoleErrors: consoleErrors.slice(0, 8),
      pageErrors: blockingErrors,
      screenshot: `data:image/png;base64,${screenshotBase64}`,
      screenshotMime: "image/png",
      reason,
      durationMs: Date.now() - startedAt,
    };
  } catch (err: unknown) {
    return {
      ...base,
      reason:
        "Render verification could not complete: " +
        (err instanceof Error ? err.message : String(err)),
      durationMs: Date.now() - startedAt,
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
