import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/live/**'],
    setupFiles: ['tests/setup.ts'],
    env: {
      NODE_ENV: 'test',
      GEMINI_API_KEY: 'test-key-never-exposed',
      SESSION_SECRET: 'test-session-secret-that-is-long-enough-1234567890',
      LOG_LEVEL: 'silent',
      ENABLE_TTS: 'false',
      ACCESS_CODE: '',
      CORS_ORIGINS: 'http://localhost:5173',
    },
    testTimeout: 15_000,
    hookTimeout: 15_000,
    restoreMocks: true,
    clearMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts', 'src/types/**'],
    },
  },
});
