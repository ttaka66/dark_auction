import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  timeout: 115_000,
  use: {
    baseURL: 'http://127.0.0.1:3100',
    launchOptions: { executablePath: process.env.AUCTION_CHROMIUM_PATH },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'mobile-chromium', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'vite --mode e2e --host 127.0.0.1 --port 3100 --strictPort',
    url: 'http://127.0.0.1:3100',
    timeout: 60_000,
  },
})
