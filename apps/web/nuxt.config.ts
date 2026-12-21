import { fileURLToPath } from 'node:url'
export default defineNuxtConfig({
  compatibilityDate: '2025-12-01',
  ssr: false,
  alias: {
    '@rackluno/billing': fileURLToPath(
      new URL('../../packages/billing/src/index.ts', import.meta.url),
    ),
    '@rackluno/shared': fileURLToPath(
      new URL('../../packages/shared/src/index.ts', import.meta.url),
    ),
  },
  vite: {
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/zrender/')) return 'chart-renderer'
          },
        },
      },
    },
  },
  devtools: { enabled: false },
  modules: ['@nuxt/ui', '@pinia/nuxt'],
  icon: {
    clientBundle: {
      icons: [
        'lucide:refresh-cw',
        'lucide:log-out',
        'lucide:building-2',
        'lucide:layers',
        'lucide:receipt-text',
        'lucide:moon',
        'lucide:sun',
        'lucide:search',
        'lucide:plus',
      ],
    },
  },
  css: ['~/main.css'],
  runtimeConfig: { public: { api: 'http://localhost:3001' } },
  fonts: { provider: 'none' },
  colorMode: { preference: 'system', classSuffix: '' },
  app: {
    head: { title: 'RackLuno · Branch access', htmlAttrs: { lang: 'en' } },
  },
})
