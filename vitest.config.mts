import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['electron/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['electron/core/**/*.ts'],
      exclude: ['**/*.test.ts', 'electron/core/**/electron*.ts'],
      thresholds: { lines: 80 },
    },
  },
});
