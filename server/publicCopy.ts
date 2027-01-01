/**
 * User-facing copy must stay model-agnostic. Routing still happens on the
 * server, but the UI, SSE steps, summaries, and errors never name a model.
 */

const MODEL_NAME_RE =
  /\b(?:GNX\s*Smith|GNX|Qwen(?:\s*[\d.]+(?:\s*\d+B)?)?|DeepSeek(?:\s*V?[\d.]+(?:\s*Flash)?)?|Gemini(?:\s*[\w.]+)?|Llama(?:\s*[\d.]+(?:\s*\d+B)?)?|GLM(?:\s*[\d.]+)?|Mistral(?:\s*Small(?:\s*[\d.]+)?)?|Kimi(?:\s*[\w.]+)?|MiniMax(?:\s*[\w.]+)?|Nemotron(?:\s*[\w.]+)?|OpenRouter|Groq|NVIDIA(?:\s*NIM)?|OVH(?:\s*AI(?:\s*Endpoints)?)?|Google AI Studio|Pollinations)\b/gi;

export function sanitizePublicText(value: unknown): string {
  const text = String(value ?? '');
  if (!text) return '';
  return text
    .replace(MODEL_NAME_RE, 'Lurk')
    .replace(/\bTrying Lurk now…/g, 'Trying another free model…')
    .replace(/\bTrying Lurk once more…/g, 'Trying again…')
    .replace(/\bLurk Lurk\b/g, 'Lurk')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function sanitizePublicEvent(event: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...event };
  if (typeof next.message === 'string') next.message = sanitizePublicText(next.message);
  if (typeof next.reply === 'string') next.reply = sanitizePublicText(next.reply);
  if (typeof next.text === 'string' && next.type !== 'delta' && next.type !== 'token') next.text = sanitizePublicText(next.text);
  if (next.step && typeof next.step === 'object') {
    const step = { ...(next.step as Record<string, unknown>) };
    if (typeof step.label === 'string') step.label = sanitizePublicText(step.label);
    if (typeof step.detail === 'string') step.detail = sanitizePublicText(step.detail);
    next.step = step;
  }
  if (next.project && typeof next.project === 'object') {
    const project = { ...(next.project as Record<string, unknown>) };
    if (typeof project.summary === 'string') project.summary = sanitizePublicText(project.summary);
    if (Array.isArray(project.messages)) {
      project.messages = project.messages.map((message) => {
        if (!message || typeof message !== 'object') return message;
        const item = { ...(message as Record<string, unknown>) };
        if (typeof item.content === 'string') item.content = sanitizePublicText(item.content);
        if (Array.isArray(item.steps)) {
          item.steps = item.steps.map((step) => {
            if (!step || typeof step !== 'object') return step;
            const clean = { ...(step as Record<string, unknown>) };
            if (typeof clean.label === 'string') clean.label = sanitizePublicText(clean.label);
            if (typeof clean.detail === 'string') clean.detail = sanitizePublicText(clean.detail);
            return clean;
          });
        }
        return item;
      });
    }
    next.project = project;
  }
  return next;
}

export const PUBLIC_COPY = {
  planning: 'Planning the app',
  writingFiles: 'Writing app files',
  checkingCode: 'Checking code',
  testingPreview: 'Testing preview',
  fixingIssues: 'Fixing issues',
  ready: 'Ready to build and fix',
} as const;
