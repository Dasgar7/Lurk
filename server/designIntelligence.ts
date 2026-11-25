export type ProjectDesignDomain =
  | "3d-game"
  | "2d-game"
  | "dashboard"
  | "ecommerce"
  | "mobile-app"
  | "marketing-site"
  | "portfolio"
  | "web-app"
  | "unknown";

const DOMAIN_RULES: Array<{ domain: ProjectDesignDomain; pattern: RegExp }> = [
  { domain: "3d-game", pattern: /\\b(3d game|three\\.js|threejs|open.world|fps|third.person|racing game|survival game|simulator)\\b/i },
  { domain: "2d-game", pattern: /\\b(game|platformer|arcade|roguelike|puzzle game|tower defense|top.down)\\b/i },
  { domain: "dashboard", pattern: /\\b(dashboard|admin panel|analytics|saas|crm|control panel)\\b/i },
  { domain: "ecommerce", pattern: /\\b(e.commerce|online store|shop|checkout|product catalog|marketplace)\\b/i },
  { domain: "mobile-app", pattern: /\\b(mobile app|ios app|android app|phone app|mobile application)\\b/i },
  { domain: "portfolio", pattern: /\\b(portfolio|personal site|developer site|creator site)\\b/i },
  { domain: "marketing-site", pattern: /\\b(landing page|marketing website|product launch|waitlist|agency website)\\b/i },
  { domain: "web-app", pattern: /\\b(web app|web application|platform|workspace|tool)\\b/i },
];

const DESIGN_GUIDANCE: Record<ProjectDesignDomain, string> = {
  "3d-game": "Design for an immersive playable world: establish camera, lighting, environment depth, readable silhouettes, coherent materials, responsive HUD, and meaningful motion. Prioritize frame rate and interaction. Use real 3D geometry/assets where available; never fake a 3D world with a static gradient.",
  "2d-game": "Design for gameplay clarity first: strong player/enemy silhouettes, readable playfield, deliberate HUD hierarchy, game-state screens, responsive touch controls, satisfying feedback, and a cohesive art direction. Keep menus distinct from the playfield.",
  dashboard: "Use an information-dense but calm product interface: clear navigation, metric hierarchy, meaningful charts/tables, filters, useful empty/loading/error states, and consistent spacing. Avoid oversized marketing hero sections.",
  ecommerce: "Build a trustworthy shopping experience: strong product imagery, clear price and availability, useful category/filter navigation, visible cart state, accessible product details, and a short, understandable checkout flow.",
  "mobile-app": "Use a mobile-first interaction model: thumb-reachable primary actions, native-feeling navigation, safe-area spacing, concise screens, accessible touch targets, and responsive behavior on small and large phones.",
  "marketing-site": "Create a conversion-focused narrative: memorable hero, concise value proposition, clear primary CTA, proof/features, visual rhythm, and a responsive footer. Avoid generic repeated card grids.",
  portfolio: "Create a distinctive editorial identity: strong typography, curated project presentation, intentional whitespace, clear biography/contact paths, and a visual system that supports the creator's work.",
  "web-app": "Design a coherent working product, not a static landing page: clear app shell, task-focused navigation, real interactive states, forms, feedback, and responsive layouts.",
  unknown: "Infer the best visual system from the user's actual brief and intended audience. Choose a deliberate layout, type scale, palette, spacing system, and interaction language rather than defaulting to a generic template.",
};

function explicitStyle(prompt: string): string | null {
  const stylePatterns: Array<[RegExp, string]> = [
    [/\\b(minimal|minimalist|clean)\\b/i, "minimal and restrained"],
    [/\\b(luxury|premium|high.end)\\b/i, "premium and refined"],
    [/\\b(brutalist|brutalism)\\b/i, "expressive brutalist"],
    [/\\b(retro|vintage|80s|90s)\\b/i, "retro-inspired"],
    [/\\b(cyberpunk|sci.fi|futuristic)\\b/i, "futuristic / sci-fi"],
    [/\\b(cartoon|comic|playful)\\b/i, "playful and illustrative"],
    [/\\b(realistic|photorealistic)\\b/i, "realistic and material-led"],
    [/\\b(editorial|magazine)\\b/i, "editorial"],
  ];
  return stylePatterns.find(([pattern]) => pattern.test(prompt))?.[1] || null;
}

/**
 * Produces a project-scoped design brief. Personal preferences are never
 * injected globally: only explicit style/color instructions in this request
 * can override the domain's visual direction.
 */
export function buildDesignIntelligenceBrief(prompt: string): string {
  const source = String(prompt || "");
  const domain = DOMAIN_RULES.find((rule) => rule.pattern.test(source))?.domain || "unknown";
  const style = explicitStyle(source);
  const colorMatch = source.match(/\\b(?:use|with|in)\\s+(?:a\\s+)?(green|blue|red|purple|orange|yellow|pink|black|white|teal|cyan|gold)\\s+(?:theme|palette|color scheme|colours?|colors?)\\b/i);
  const explicitColor = colorMatch?.[1];
  const guidance = DESIGN_GUIDANCE[domain];
  return [
    "LURK DESIGN INTELLIGENCE BRIEF",
    `Project domain: ${domain}`,
    `Visual direction: ${style || "infer from the product's audience, genre, and purpose"}`,
    explicitColor ? `Explicit palette instruction: ${explicitColor}; use it as an accent or system palette only where it improves hierarchy.` : "Palette policy: choose colors for this project and audience; do not apply the account owner's favorite color as a global default.",
    `Domain guidance: ${guidance}`,
    "Quality rules: establish a consistent design system before implementing screens; vary composition instead of repeating generic cards; use real, relevant imagery/assets when available; ensure contrast, keyboard/touch accessibility, responsive layouts, and polished loading/empty/error/success states.",
    "Do not claim an asset, animation, 3D model, or interaction exists unless it is implemented and verified. If a requested capability is unavailable, create the best honest fallback and report the limitation.",
  ].join("\\n");
}
