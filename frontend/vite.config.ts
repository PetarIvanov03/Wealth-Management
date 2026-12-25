/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Strict Content Security Policy, injected as a meta tag in production builds only.
 * The dev server needs inline scripts (React Refresh), so it runs without it.
 * Note: frame-ancestors cannot be set from a meta tag; GitHub Pages cannot send headers.
 */
function cspPlugin(supabaseUrl: string | undefined): Plugin {
  const connect = ["'self'"];
  if (supabaseUrl) connect.push(new URL(supabaseUrl).origin);
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
  return {
    name: 'wm-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    plugins: [react(), cspPlugin(env.VITE_SUPABASE_URL)],
    // When this build was made (UTC), for reports about a problem.
    define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
    server: {
      // sample-data/demo.json lives one level up, at the repo root.
      fs: { allow: ['..'] },
    },
    build: {
      // No inline data: fonts or scripts; everything is a file served from 'self'.
      assetsInlineLimit: 0,
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.{ts,tsx}', '../supabase/functions/_shared/**/*.test.ts'],
      exclude: ['src/**/*.local.test.ts', 'node_modules/**'],
    },
  };
});
