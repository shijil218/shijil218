import { anthropic } from './anthropic.js';
import { gemini } from './gemini.js';
import { openAiCompatible } from './openai.js';
import type { AiRegistry } from '../service.js';

export function buildAiRegistry(): AiRegistry {
  return { openai: openAiCompatible('openai', 'OpenAI'), anthropic: anthropic(), gemini: gemini(), custom: openAiCompatible('custom', 'Custom AI') };
}
