/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WS_URL?: string;
  readonly NEXT_PUBLIC_WS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface LoopaDebug {
  getSnapshot: () => unknown;
  setAngle: (angle: number) => void;
  start: () => void;
  frames?: number;
}

interface Window {
  __loopa?: LoopaDebug;
}
