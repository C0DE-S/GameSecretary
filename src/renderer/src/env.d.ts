/// <reference types="vite/client" />
/// <reference types="electron-vite/node" />
import type { GsApi } from '../../shared/types'

declare global {
  interface Window {
    gs: GsApi
  }
}

declare global {
  const __APP_VERSION__: string
}
