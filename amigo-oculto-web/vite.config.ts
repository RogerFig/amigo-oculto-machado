import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { redactAuthProxyError } from './config/redact-auth-proxy.ts';

export default defineConfig(({ mode }) => {
  const connected = ['connected', 'connected-e2e'].includes(mode);
  const target = mode === 'connected-e2e' ? 'http://127.0.0.1:3003' : 'http://127.0.0.1:3001';
  return {
    define: { __CONNECTED__: JSON.stringify(connected), __GOOGLE_TEST__: JSON.stringify(mode === 'connected-e2e') },
    plugins: [react(), {
      name: 'app-title',
      transformIndexHtml: html => connected ? html.replace('Amigo — protótipo da versão 2.0', 'Amigo 2.0 — acesso local') : html,
    }],
    build: { outDir: connected ? 'dist-connected' : 'dist' },
    server: {
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local-mail/**', '**/.browser-test-mail/**', '**/.email-test-mail-*/**'] },
      ...(connected ? { proxy: {
        '/api/v2': { target, changeOrigin: false, configure(proxy) { proxy.on('error', redactAuthProxyError); } },
        '/auth': { target, changeOrigin: false, configure(proxy) { proxy.on('error', redactAuthProxyError); } },
      }, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } } : {}),
    },
    test: {
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
      environment: 'jsdom',
      clearMocks: true,
    },
  };
});
