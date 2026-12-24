export type AIProvider = 'gemini' | 'groq';

export type AIModelId = 'openai/gpt-oss-120b' | 'gemini-3.5-flash-lite' | 'gemini-4-helium';

export interface AIModelOption {
  id: AIModelId;
  label: string;
  provider: AIProvider;
  badge: string;
}

// Keep in sync with MODEL_PROVIDERS in backend/server.ts.
export const AI_MODELS: AIModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', provider: 'gemini', badge: 'Fast · Free' },
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', provider: 'groq', badge: 'Groq Fast' },
  { id: 'gemini-4-helium', label: 'Gemini 4 Helium', provider: 'gemini', badge: 'Deep' },
];

export const DEFAULT_AI_MODEL: AIModelId = 'gemini-3.5-flash-lite';

export function isAIModelId(value: unknown): value is AIModelId {
  return typeof value === 'string' && AI_MODELS.some((model) => model.id === value);
}

export function readStoredAIModel(storageKey: string, fallback: AIModelId = DEFAULT_AI_MODEL): AIModelId {
  if (typeof window === 'undefined') return fallback;

  try {
    const value = localStorage.getItem(storageKey);
    return isAIModelId(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writeStoredAIModel(storageKey: string, model: AIModelId) {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(storageKey, model);
  } catch {
    // ignore storage failures
  }
}

