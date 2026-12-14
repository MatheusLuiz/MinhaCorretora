/**
 * Entra UMA vez e guarda a sessão (cookie) para os testes logados reaproveitarem: o login tem limite de
 * 10 tentativas por minuto por IP, e entrar a cada teste esbarrava nele. Sem E2E_EMAIL/E2E_SENHA, grava uma
 * sessão vazia (os testes logados são pulados).
 */
import { expect, test as setup } from '@playwright/test';
import { ARQUIVO_SESSAO } from './sessao';

setup('entrar com o usuário de teste', async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const senha = process.env.E2E_SENHA;
  if (email && senha) {
    await page.goto('/login');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  }
  await page.context().storageState({ path: ARQUIVO_SESSAO });
});
