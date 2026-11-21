import { TemplateBlueprint } from '../types/lurk';

/**
 * Runtime metadata only. Projects are always planned and written by the selected
 * AI model through /api/agent/generate; no bundled source files are used as output.
 */
export function matchBlueprintForPrompt(prompt: string): TemplateBlueprint {
  const cleanTitle = prompt
    .replace(/^(build|make|create|design|develop)\s+(me\s+)?(a\s+|an\s+)?/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  const title = cleanTitle
    ? cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1, 48)
    : 'AI Project';
  const lower = prompt.toLowerCase();
  const isGame = /\b(game|playable|arcade|survival|racing|platformer)\b/.test(lower);
  const is3D = /\b(3d|three[- ]dimensional|3d game)\b/.test(lower);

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
