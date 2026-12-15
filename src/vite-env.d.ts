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
