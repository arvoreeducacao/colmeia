import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['src/**/*.test.ts', 'web/src/**/*.test.{ts,tsx}', 'candidate/src/**/*.test.{ts,tsx}', 'sandbox/**/*.test.mjs'] },
})
