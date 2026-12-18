export type Profile = {
  id: string; display_name: string | null; theme: 'system' | 'light' | 'dark';
  chat_language: string; voice_input_language: string; speak_language: string;
  memory_enabled: boolean; memory_auto_save: boolean; private_mode: boolean;
};
export type Conversation = { id: string; title: string; is_private: boolean; created_at: string; updated_at: string };
export type Message = { id: string; conversation_id: string; role: 'user' | 'assistant' | 'system'; content: string; created_at: string };
