/**
 * Telas sem login: tela de login, redirecionamento sem sessão, senha errada, página inexistente e
 * cabeçalhos de segurança. Não grava nada além de uma "falha de login" de um e-mail inexistente no log de acesso.
 */
import { expect, test } from '@playwright/test';

test('tela de login: campos de e-mail e senha e o botão Entrar', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await expect(page.getByLabel('Senha')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
});

test('sem sessão, uma tela do sistema manda para o login lembrando o endereço', async ({ page }) => {
  await page.goto('/clientes');
  await expect(page).toHaveURL(/\/login\?voltar=%2Fclientes$/);
});

test('senha errada: mensagem em português, sem dizer se o e-mail existe', async ({ page }) => {
  await page.goto('/login');
  // e-mail inexistente e único por execução: não esbarra no bloqueio por e-mail (10 falhas em 15 min)
  await page.getByLabel('E-mail').fill(`teste-tela-${Date.now()}@invalido.local`);
  await page.getByLabel('Senha').fill('senha-errada-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  // (o Next tem outro role="alert", vazio: o anunciador de rotas; por isso pelo texto)
  await expect(page.getByText('E-mail ou senha inválidos.')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('endereço inexistente sem sessão: vai para o login (não revela o que existe)', async ({ page }) => {
  // A rota pega-tudo do sistema atende qualquer endereço e o layout exige sessão. Logado, aparece a página
  // "não encontrada" (teste em logado.spec.ts).
  await page.goto('/login/nao-existe');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('E-mail')).toBeVisible();
});

test('cabeçalhos de segurança na tela e na API; sem x-powered-by', async ({ request }) => {
  const tela = await request.get('/login');
  expect(tela.headers()['x-frame-options']).toBe('DENY');
  expect(tela.headers()['x-content-type-options']).toBe('nosniff');
  expect(tela.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(tela.headers()['x-powered-by']).toBeUndefined();
  const api = await request.get('/api/saude');
  expect(api.ok()).toBeTruthy();
  expect(api.headers()['x-content-type-options']).toBe('nosniff');
  expect(api.headers()['cache-control']).toBe('no-store');
});

test('API sem login responde 401 (não vaza dado)', async ({ request }) => {
  const r = await request.get('/api/clientes?busca=a');
  expect(r.status()).toBe(401);
});
