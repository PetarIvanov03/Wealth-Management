/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Integration tests against the local Supabase stack in Docker (`npx supabase start`).
// Not run in CI. See src/data/supabase/SupabaseDataSource.local.test.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.local.test.ts'],
    testTimeout: 20000,
  },
});
