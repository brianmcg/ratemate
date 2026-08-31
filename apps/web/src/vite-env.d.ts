/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Optional, not `string`: .env.example documents every variable as having a
  // development default, so this is absent whenever the app runs without a .env.
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
