import { defineConfig } from 'vitest/config';

// D-25: the decision engine decides what people change on their heating, so its
// coverage is enforced; the rest of the code has tests by requirement, not by number.
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/engine/**'],
      exclude: ['src/engine/index.ts', 'src/engine/types.ts'],
      reporter: ['text', 'text-summary'],
      thresholds: { branches: 90, lines: 95, statements: 95, functions: 95 },
    },
  },
});
