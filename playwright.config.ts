import 'dotenv/config'
import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  use: {
    channel: process.env.PLAYWRIGHT_CHANNEL,
    baseURL: 'http://localhost:3000',
  },
  expect: { timeout: 10000 },
})
