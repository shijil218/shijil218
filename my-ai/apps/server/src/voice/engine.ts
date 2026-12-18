import { detectLanguage, speakLanguage } from './detect.js';
import {
  ProviderError, type LibraryVoice, type ProviderId, type SupportLevel, type VoiceMode, type VoicePrefs, type VoiceProfile, type VoiceProvider,
} from './types.js';

export type Registry = Map<ProviderId, VoiceProvider>;

export type Resolved = {
  provider: VoiceProvider;
  voiceId: string;
  language: string;
  mode: VoiceMode;
  profileId: string | null;
  support: SupportLevel | 'none';
  fallback: { reason: string } | null;
};

const supportOf = (p: VoiceProvider, lang: string): SupportLevel | 'none' => p.languageSupport[lang] ?? 'none';
const rank = { native: 2, unverified: 1, none: 0 } as const;

export type Library = (p: VoiceProvider) => Promise<LibraryVoice[]>;

/**
 * Chooses provider + voice for one utterance. Never invents IDs: every voice comes from the user's
 * saved selection, their cloned profile, or a provider's own live voice list.
 */
export async function resolveVoice(args: {
  prefs: VoicePrefs; profiles: VoiceProfile[]; text: string; registry: Registry; library: Library;
  override?: { mode?: VoiceMode; language?: string };
}): Promise<Resolved> {
  const { prefs, profiles, registry, library } = args;
  const mode = args.override?.mode ?? prefs.mode;
  const reqLang = args.override?.language ?? prefs.language;
  const language = speakLanguage(reqLang === 'auto' ? detectLanguage(args.text) : reqLang);
  const configured = [...registry.values()].filter((p) => p.configured);

  let provider: VoiceProvider | undefined;
  let voiceId: string | undefined;
  let profileId: string | null = null;

  if (mode === 'cloned') {
    const prof = profiles.find((p) => p.id === prefs.cloned_profile_id && p.status === 'ready' && p.voice_type === 'cloned');
    if (!prof) throw new ProviderError(409, 'No cloned voice is selected. Create one in Voice Studio or switch voice mode.', 'no_cloned_voice');
    provider = registry.get(prof.provider);
    if (!provider?.configured) throw new ProviderError(503, `Provider "${prof.provider}" for your cloned voice is not configured on the server.`, 'provider_not_configured');
    voiceId = prof.provider_voice_id; profileId = prof.id;
    // A cloned voice cannot be swapped to another provider; speak the language it supports or fail clearly.
    const lvl = supportOf(provider, language);
    if (lvl === 'none') throw new ProviderError(422, `Your cloned voice provider does not support "${language}".`, 'language_unsupported');
    return { provider, voiceId, language, mode, profileId, support: lvl, fallback: null };
  }

  const wantedProvider = mode === 'female' ? prefs.female_provider : prefs.male_provider;
  const wantedVoice = mode === 'female' ? prefs.female_voice_id : prefs.male_voice_id;
  const chosen = wantedProvider ? registry.get(wantedProvider) : undefined;
  let fallback: Resolved['fallback'] = null;

  if (chosen?.configured && wantedVoice) {
    const lvl = supportOf(chosen, language);
    if (lvl !== 'none') {
      return { provider: chosen, voiceId: wantedVoice, language, mode, profileId: null, support: lvl, fallback: null };
    }
    fallback = { reason: `${chosen.id} does not support "${language}"` };
  }

  // Fallback / first-use: best configured provider for this language, voice picked from its LIVE list.
  const candidates = configured
    .filter((p) => supportOf(p, language) !== 'none')
    .sort((a, b) => rank[supportOf(b, language) as SupportLevel] - rank[supportOf(a, language) as SupportLevel]);
  const gender = mode;
  for (const p of candidates) {
    const voices = await library(p);
    const v = voices.find((x) => x.gender === gender && (x.languages.length === 0 || x.languages.includes(language)));
    if (v) {
      if (!fallback && wantedVoice && chosen) fallback = { reason: 'selected voice unavailable' };
      return { provider: p, voiceId: v.id, language, mode, profileId: null, support: supportOf(p, language), fallback };
    }
  }
  throw new ProviderError(503, `No configured voice provider offers a ${gender} voice for "${language}". Configure Google Cloud TTS or ElevenLabs.`, 'no_voice_available');
}
