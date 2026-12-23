import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), tailwind(), cloudflare(
    command === 'serve' && mode === 'e2e'
      ? { configPath: 'wrangler.e2e.jsonc', persistState: false }
      : {},
  )],
}))
