import { TemplateBlueprint } from '../types/lurk';

/**
 * Curated starter cards for the Templates screen. These are prompts and planning
 * metadata only; Lurk's selected model generates the actual project files.
 */
export const ALL_BLUEPRINTS: TemplateBlueprint[] = [
  {
    id: 'starter-web-app',
    name: 'Modern Web App',
    type: 'App',
    prompt: 'Build a polished, responsive web app with a clean dashboard and working navigation',
    summary: 'A responsive application starter with a dashboard, reusable components, and clear navigation.',
    keywords: ['app', 'dashboard', 'web'],
    todos: ['Plan the app structure', 'Build responsive screens', 'Connect interactions', 'Test the experience'],
    suggestions: ['Add authentication', 'Add persistent data'],
    files: [],
  },
  {
    id: 'starter-2d-game',
    name: '2D Arcade Game',
    type: '2D Game',
    prompt: 'Create a complete playable 2D arcade game with smooth controls, scoring, and restart',
    summary: 'A playable arcade-game starting point with input handling, scoring, and a game loop.',
    keywords: ['game', 'arcade', '2d'],
    todos: ['Plan gameplay and controls', 'Build the game loop', 'Add scoring and feedback', 'Test restart and input'],
    suggestions: ['Add sound effects', 'Add difficulty levels'],
    files: [],
  },
  {
    id: 'starter-3d-game',
    name: '3D Game World',
    type: '3D Game',
    prompt: 'Create an interactive 3D game scene with player movement, camera controls, and an objective',
    summary: 'A 3D scene starter with player movement, camera behavior, and a simple objective.',
    keywords: ['game', '3d', 'world'],
    todos: ['Plan the scene and controls', 'Build the 3D environment', 'Implement player movement', 'Test camera and collisions'],
    suggestions: ['Add environment assets', 'Add missions and collectibles'],
    files: [],
  },
];

/**
 * Runtime metadata only. Projects are always planned and written by the selected
 * AI model through /api/agent/generate; no bundled source files are used as output.
 */
export function matchBlueprintForPrompt(prompt: string): TemplateBlueprint {
  const cleanTitle = prompt
    .replace(/^(build|make|create|design|develop)\\s+(me\\s+)?(a\\s+|an\\s+)?/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  const title = cleanTitle
    ? cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1, 48)
    : 'AI Project';
  const lower = prompt.toLowerCase();
  const isGame = /\\b(game|playable|arcade|survival|racing|platformer)\\b/.test(lower);
  const is3D = /\\b(3d|three[- ]dimensional|3d game)\\b/.test(lower);

  return {
    id: 'ai-' + Date.now(),
    name: title,
    type: isGame ? (is3D ? '3D Game' : '2D Game') : 'App',
    prompt,
    summary: `AI-generated project based on: ${prompt}`,
    keywords: [],
    todos: [
      'Analyze the idea and plan the project',
      'Design the project structure',
      'Generate original source files with the selected AI model',
      'Run checks and repair issues',
      'Launch the generated project preview',
    ],
    suggestions: [],
    files: [],
  };
}
