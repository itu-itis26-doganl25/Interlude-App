// Owner: B (Lara Doğan). Frontend build and test configuration (WBS-1.5).

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const frontendTests = fileURLToPath(new URL('./tests/', import.meta.url));

  return {
    resolve: {
      alias: {
        '@vitest/coverage-v8': fileURLToPath(new URL('./node_modules/@vitest/coverage-v8/dist/index.js', import.meta.url)),
      },
    },
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: env.DEV_API_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
        '/ws': {
          target: env.DEV_API_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
          ws: true,
        },
        // Uploaded files in local development. Room socket messages carry them as
        // /media/... paths (no request to make them absolute); Azure gives full URLs.
        '/media': {
          target: env.DEV_API_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      dir: frontendTests,
      setupFiles: [fileURLToPath(new URL('./tests/setup.ts', import.meta.url))],
      include: ['**/*.{test,spec}.{ts,tsx}'],
      // Tests do not check styles. Loading the stylesheets makes jsdom apply every
      // rule on each getByRole() call, which made tests time out once the CSS grew.
      css: false,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['**/*.d.ts'],
      },
    },
  };
});
