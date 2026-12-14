import { defineConfig } from '@playwright/test';

/**
 * Testes de TELA (Playwright) contra o sistema JÁ RODANDO (npm run dev ou npm start). Não sobe servidor.
 *
 *   npm run test:telas -w frontend                         → http://localhost:3000, navegador Edge do Windows
 *   E2E_URL=https://seguros... npm run test:telas -w frontend
 *   E2E_EMAIL=... E2E_SENHA=... npm run test:telas -w frontend   → também os testes LOGADOS (só leitura)
 *
 * Navegador: o Edge instalado no Windows (sem download). Em outra máquina/CI, E2E_NAVEGADOR=chromium usa o
 * Chromium do Playwright (instalar com `npx playwright install chromium`).
 * Um teste por vez (workers: 1): o login tem limite de tentativas por minuto.
 */
const navegador = process.env.E2E_NAVEGADOR ?? (process.platform === 'win32' ? 'msedge' : 'chromium');

export default defineConfig({
  testDir: './test/e2e',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_URL ?? 'http://localhost:3000',
    ...(navegador === 'chromium' ? {} : { channel: navegador }),
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  outputDir: 'test-results',
  // "setup" entra uma vez (login.setup.ts); os testes reaproveitam a sessão.
  projects: [
    { name: 'setup', testMatch: /login\.setup\.ts/ },
    { name: 'telas', dependencies: ['setup'], testIgnore: /login\.setup\.ts/ },
  ],
});
