/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Modo llamada (SPEC-08): 'true' muestra el botón Llamar; sin definir = oculto. */
  readonly VITE_VOICE_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
