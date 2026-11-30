/// <reference types="@dcloudio/types" />
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_INSPECTION_API_BASE_URL?: string
  readonly VITE_INSPECTION_ALLOW_INSECURE_LOCAL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
