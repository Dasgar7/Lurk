/** True for chat-like questions/greetings, false for build or edit requests. */
export function isQuestionMessage(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (/^(hi|hello|hey|hiya|howdy|good morning|good afternoon|good evening|thanks|thank you|bye|goodbye|how are you|what'?s up)\b[\s!.?,]*$/i.test(value)) {
    return true;
  }
  if (/^(what|how|why|who|where|when|which|can you|could you|would you|do you|does|did|is|are|was|were|explain|tell me about|help me understand)\b/i.test(value)) {
    if (/\b(build|create|make|design|add|change|update|fix|remove|delete|rename)\b/i.test(value) && /\b(app|site|website|page|game|tool|button|color|theme|title|text|section|feature)\b/i.test(value)) {
      if (/^(can you|could you|would you|will you)\b/i.test(value)) return false;
    }
    return true;
  }
  return false;
}

export function titleFromPrompt(prompt: string): string {
  const quoted = prompt.match(/\bcalled\s+["“']?([^"”'\n.,]{2,42})/i) || prompt.match(/\bnamed\s+["“']?([^"”'\n.,]{2,42})/i);
  if (quoted) return quoted[1].trim();
  const cleaned = prompt
    .replace(/^(please\s+)?(build|create|make|design|develop|generate|code|implement)\s+(me\s+)?(a|an|the|my|our)?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'New project';
  const words = cleaned.split(' ').slice(0, 4).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
