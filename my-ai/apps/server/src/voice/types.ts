export type ProviderId = 'elevenlabs' | 'openai' | 'google';
export const PROVIDER_IDS: ProviderId[] = ['elevenlabs', 'openai', 'google'];
export type VoiceMode = 'cloned' | 'female' | 'male';
export type Gender = 'female' | 'male' | 'neutral';
/** native = documented support; unverified = provider accepts the language but quality is not guaranteed. */
export type SupportLevel = 'native' | 'unverified';

export type LibraryVoice = {
  provider: ProviderId;
  id: string;
  name: string;
  gender: Gender;
  languages: string[]; // primary subtags ('en','ml'); empty = provider did not state (multilingual model)
  preview_url?: string;
  category?: string;
};

export type AudioResult = { body: Uint8Array | ReadableStream<Uint8Array>; contentType: string };

export type SynthRequest = { text: string; voiceId: string; language: string; speed: number; pitch: number };
export type CloneFile = { name: string; mime: string; data: Buffer };

export interface VoiceProvider {
  id: ProviderId;
  configured: boolean;
  capabilities: { clone: boolean; pitch: boolean; streaming: boolean; speed: [number, number] };
  languageSupport: Record<string, SupportLevel>;
  listVoices(): Promise<LibraryVoice[]>;
  synthesize(req: SynthRequest): Promise<AudioResult>;
  cloneVoice?(req: { name: string; description?: string; files: CloneFile[] }): Promise<{ voiceId: string }>;
  deleteVoice?(voiceId: string): Promise<void>;
}

export class ProviderError extends Error {
  constructor(public status: number, message: string, public code = 'provider_error') { super(message); }
}

export type VoicePrefs = {
  mode: VoiceMode;
  cloned_profile_id: string | null;
  female_provider: ProviderId | null;
  female_voice_id: string | null;
  male_provider: ProviderId | null;
  male_voice_id: string | null;
  speed: number;
  pitch: number;
  volume: number;
  language: string; // 'auto' | primary subtag
  auto_play: boolean;
  hands_free: boolean;
  push_to_talk: boolean;
};
export const DEFAULT_PREFS: VoicePrefs = {
  mode: 'female', cloned_profile_id: null, female_provider: null, female_voice_id: null, male_provider: null,
  male_voice_id: null, speed: 1, pitch: 0, volume: 1, language: 'auto', auto_play: true, hands_free: false, push_to_talk: false,
};

export type VoiceProfile = {
  id: string; provider: ProviderId; provider_voice_id: string; name: string; voice_type: VoiceMode;
  language: string; status: 'pending' | 'ready' | 'failed'; is_default: boolean;
  consent_status: 'none' | 'recorded' | 'revoked'; created_at: string;
};

export type ConsentInput = {
  provider: ProviderId; statement_version: string; statement_text: string;
  attests_own_voice: boolean; attests_authorization: boolean;
  subject_name: string | null; authorization_note: string | null; ip_hash: string | null; user_agent: string | null;
};
