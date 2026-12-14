/**
 * Telas LOGADO (só leitura: abre as telas, não cria nem altera nada). Rodam só com um usuário de teste:
 *   E2E_EMAIL=... E2E_SENHA=... npm run test:telas -w frontend
 * Use um usuário com acesso às telas (ex.: um Administrador de teste). Sem as variáveis, são puladas.
 */
import { expect, test } from '@playwright/test';
import { ARQUIVO_SESSAO } from './sessao';

const EMAIL = process.env.E2E_EMAIL;
const SENHA = process.env.E2E_SENHA;
test.skip(!EMAIL || !SENHA, 'defina E2E_EMAIL e E2E_SENHA para rodar os testes logados');
// Sessão do login.setup.ts: entra uma vez só (o login tem limite de 10 tentativas por minuto por IP).
test.use({ storageState: ARQUIVO_SESSAO });

/** Telas do menu: cada uma tem de abrir sem a tela de erro e sem erro de JavaScript. */
const TELAS: [string, string][] = [
  ['/', 'Início'],
  ['/clientes', 'Clientes'],
  ['/cotacoes', 'Cotações'],
  ['/atendimentos', 'Atendimentos'],
  ['/dashboard/producao', 'Dashboard de produção'],
  ['/dashboard/projecao', 'Projeção'],
  ['/dashboard/comparativo', 'Comparativo'],
  ['/financeiro/parcelas-pendentes', 'Parcelas pendentes'],
  ['/financeiro/primeiro-pagamento', 'Primeiro pagamento'],
  ['/administrativo/pendencias', 'Pendências de importação'],
  ['/administrativo/pendencias-documentais', 'Pendências documentais'],
  ['/administrativo/importacao', 'Importar dados'],
  ['/relatorios/clientes', 'Relatório de clientes'],
  ['/relatorios/comissao', 'Relatório de comissão'],
];

test.describe('logado', () => {
  for (const [rota, nome] of TELAS) {
    test(`abre ${nome} (${rota}) sem erro`, async ({ page }) => {
      const errosJs: string[] = [];
      page.on('pageerror', (e) => errosJs.push(e.message));
      await page.goto(rota);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { name: 'Algo deu errado' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toHaveCount(0);
      await expect(page).not.toHaveURL(/\/login/);
      expect(errosJs, `erros de JavaScript em ${rota}`).toEqual([]);
    });
  }

  test('sessão expirada: a próxima chamada leva ao login e, depois de entrar, volta para a tela', async ({ page, context }) => {
    await page.goto('/clientes');
    await page.waitForLoadState('networkidle');
    await context.clearCookies(); // simula a sessão vencida
    await page.getByPlaceholder(/Nome, CPF\/CNPJ/).fill('teste sessao');
    await expect(page).toHaveURL(/\/login\?voltar=%2Fclientes/, { timeout: 15_000 });
    await page.getByLabel('E-mail').fill(EMAIL!);
    await page.getByLabel('Senha').fill(SENHA!);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/clientes/, { timeout: 15_000 });
  });

  test('endereço inexistente dentro do sistema: página "não encontrada" com o menu', async ({ page }) => {
    await page.goto('/tela-que-nao-existe');
    await expect(page.getByText('Este endereço não existe ou a tela mudou de lugar.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ir para o início' })).toBeVisible();
  });
});
