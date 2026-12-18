import type { Config } from '../../config.js';
import type { Registry } from '../engine.js';
import { elevenLabs } from './elevenlabs.js';
import { googleTts } from './google.js';
import { openAi } from './openai.js';

/** API keys come from server environment only. */
export function buildRegistry(cfg: Pick<Config, 'voice'>): Registry {
  const v = cfg.voice;
  return new Map([
    ['elevenlabs', elevenLabs({ apiKey: v.elevenlabsKey, modelId: v.elevenlabsModel })],
    ['openai', openAi({ apiKey: v.openaiKey })],
    ['google', googleTts({ apiKey: v.googleKey })],
  ] as const);
}
