import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Only run the TypeScript sources. Without this, once `npm run build`
    // emits dist/, vitest also discovers dist/*.test.js -- compiled
    // CommonJS copies of the same tests, which fail with
    // "Vitest cannot be imported in a CommonJS module using require()".
    // The dist/ output is the published artifact; it is not the test input.
    include: ['src/**/*.test.ts'],
  },
});
