import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:5187'
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'dist/e2e-' + Date.now(),
  use: { baseURL, reducedMotion: 'reduce', trace: 'retain-on-failure' },
  webServer: {
    command: 'pnpm run dev --host 127.0.0.1 --port 5187 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
