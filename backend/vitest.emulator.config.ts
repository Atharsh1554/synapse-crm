import { defineConfig } from 'vitest/config';

// Run via: firebase emulators:exec --only auth,firestore "npm run test:emulator"  (needs Firebase CLI + Java)
export default defineConfig({
  test: { include: ['tests/emulator/**/*.test.ts'], environment: 'node', testTimeout: 20_000, fileParallelism: false },
});
