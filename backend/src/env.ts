import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { config } from "dotenv";

// O .env fica na raiz do projeto. Variáveis já definidas no terminal
// têm prioridade (dotenv não sobrescreve) — útil para testes.
for (const caminho of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../.env")]) {
  if (existsSync(caminho)) {
    config({ path: caminho, quiet: true });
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
  DATABASE_URL: obrigatoria("DATABASE_URL"),
  BETTER_AUTH_SECRET: obrigatoria("BETTER_AUTH_SECRET"),
  /** URL que o NAVEGADOR usa (o frontend; /api/* é repassado para cá) */
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  FRONTEND_URL: process.env.FRONTEND_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  /**
   * FRONTEND_URL + o mesmo endereço pelo IP desta máquina na rede (ex.: http://192.168.0.10:3000),
   * para o login funcionar também quando a tela é aberta pelo IP. 16/11/2026.
   */
  get ORIGENS_FRONTEND(): string[] {
    const url = new URL(this.FRONTEND_URL);
    const ips = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i && i.family === "IPv4" && !i.internal)
      .map((i) => `${url.protocol}//${i!.address}${url.port ? `:${url.port}` : ""}`);
    return [this.FRONTEND_URL, ...ips];
  },
  /** 127.0.0.1: a API só aceita conexões da própria máquina (o frontend) */
  HOST: process.env.BACKEND_HOST ?? "127.0.0.1",
  PORT: Number(process.env.BACKEND_PORT ?? 3333),
  PRODUCAO: process.env.NODE_ENV === "production",
};
