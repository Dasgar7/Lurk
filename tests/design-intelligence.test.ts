import { describe, expect, it } from "vitest";
import { buildDesignIntelligenceBrief } from "../server/designIntelligence";

describe("Lurk Design Intelligence", () => {
  it("recognizes 3D games and applies immersive world guidance", () => {
    const brief = buildDesignIntelligenceBrief("Build a realistic 3D open-world survival game");
    expect(brief).toContain("Project domain: 3d-game");
    expect(brief).toContain("immersive playable world");
  });

  it("recognizes dashboards and avoids marketing-page layouts", () => {
    const brief = buildDesignIntelligenceBrief("Create an analytics dashboard for a SaaS product");
    expect(brief).toContain("Project domain: dashboard");
    expect(brief).toContain("Avoid oversized marketing hero sections");
  });

  it("does not impose a global green preference", () => {
    const brief = buildDesignIntelligenceBrief("Create a portfolio website");
    expect(brief).toContain("do not apply the account owner's favorite color as a global default");
    expect(brief).not.toContain("Explicit palette instruction: green");
  });

  it("respects an explicit color request", () => {
    const brief = buildDesignIntelligenceBrief("Build a landing page with a green color scheme");
    expect(brief).toContain("Explicit palette instruction: green");
  });
});
