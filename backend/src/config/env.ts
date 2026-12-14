import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { config } from 'dotenv';

// O .env fica na raiz do projeto. Variáveis já definidas no terminal
// têm prioridade (dotenv não sobrescreve) — útil para testes.
// Raiz do projeto = pasta do .env encontrado (a API roda de backend/, os scripts também).
let raizProjeto = resolve(process.cwd(), '..');
for (const caminho of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../.env')]) {
  if (existsSync(caminho)) {
    config({ path: caminho, quiet: true });
    raizProjeto = dirname(caminho);
    break;
  }
}

function obrigatoria(nome: string): string {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Variável ${nome} não definida no .env`);
  return valor;
}

export const env = {
  /** usuário minhacorretora_app (só dados) */
  DATABASE_URL: obrigatoria('DATABASE_URL'),
  BETTER_AUTH_SECRET: obrigatoria('BETTER_AUTH_SECRET'),
  /** URL que o NAVEGADOR usa (o frontend; /api/* é repassado para cá) */
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
  FRONTEND_URL: process.env.FRONTEND_URL ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
  /**
   * FRONTEND_URL + o mesmo endereço pelo IP desta máquina na rede (ex.: http://192.168.0.10:3000),
   * para o login funcionar também quando a tela é aberta pelo IP. 16/11/2026.
   */
  get ORIGENS_FRONTEND(): string[] {
    const url = new URL(this.FRONTEND_URL);
    const ips = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal)
      .map((i) => `${url.protocol}//${i!.address}${url.port ? `:${url.port}` : ''}`);
    return [this.FRONTEND_URL, ...ips];
  },
  /** 127.0.0.1: a API só aceita conexões da própria máquina (o frontend) */
  HOST: process.env.BACKEND_HOST ?? '127.0.0.1',
  PORT: Number(process.env.BACKEND_PORT ?? 3333),
  PRODUCAO: process.env.NODE_ENV === 'production',
  /**
   * Horas que a sessão dura a partir do LOGIN, sem renovar com o uso (01/12/2026: "7 dias é muito tempo para a
   * produção"). Passou disso, entra de novo. .env SESSAO_HORAS (1 a 24); padrão 8 (uma jornada).
   */
  SESSAO_HORAS: (() => {
    const h = Number(process.env.SESSAO_HORAS ?? 8);
    if (!Number.isInteger(h) || h < 1 || h > 24) throw new Error('SESSAO_HORAS deve ser um número inteiro de 1 a 24.');
    return h;
  })(),
  /**
   * Pasta dos arquivos enviados (importações, extratos de comissão). Caminho relativo = a partir da raiz
   * do projeto. Padrão: <projeto>/arquivos (fora do git). 01/12/2026.
   */
  ARQUIVOS_DIR: (() => {
    const v = process.env.ARQUIVOS_DIR || 'arquivos';
    return isAbsolute(v) ? v : resolve(raizProjeto, v);
  })(),
};

// Produção (01/12/2026): não sobe com configuração insegura ou faltando — melhor falhar no deploy do que
// rodar com segredo fraco ou com a URL de desenvolvimento (o login confere a origem por ela).
if (env.PRODUCAO) {
  const problemas: string[] = [];
  if (env.BETTER_AUTH_SECRET.length < 32) problemas.push('BETTER_AUTH_SECRET precisa de 32+ caracteres aleatórios');
  if (/^change|^troque|^segredo|^secret/i.test(env.BETTER_AUTH_SECRET)) problemas.push('BETTER_AUTH_SECRET ainda é o valor de exemplo');
  if (!process.env.BETTER_AUTH_URL) problemas.push('BETTER_AUTH_URL não definida (URL que o navegador usa, ex.: https://seguros.minhacorretora.com.br)');
  if (env.HOST !== '127.0.0.1' && env.HOST !== 'localhost')
    problemas.push(`BACKEND_HOST=${env.HOST}: a API deve escutar só em 127.0.0.1 (o Next repassa /api/*)`);
  if (problemas.length) throw new Error(`Configuração de produção inválida:\n - ${problemas.join('\n - ')}`);
}
