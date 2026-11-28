/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set only for unattended development runs (fixtures/autorun.mjs). */
  readonly WXT_AUTORUN_URL?: string;
  /** PerunGate (Hackathon TelIT): the API key, and optionally another base URL and default model. */
  readonly WXT_PERUN_API_KEY?: string;
  readonly WXT_PERUN_BASE_URL?: string;
  readonly WXT_PERUN_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
