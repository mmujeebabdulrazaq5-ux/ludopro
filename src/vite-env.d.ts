/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** https://xxxx.supabase.co  (Supabase > Project Settings > API) */
  readonly VITE_SUPABASE_URL?: string;
  /** the "anon" / "publishable" key (safe to expose, Row Level Security protects the data) */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface ImportMetaEnv {
  /** optional TURN relay for voice chat on strict networks: turn:host:3478?transport=udp,turns:host:443?transport=tcp */
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
}
