// Configuração do Prisma CLI (migrate, db pull, generate). Rodar a partir de db/
// (ou pela raiz: npm run db:status / db:deploy / db:generate).
// A CLI usa MIGRATE_DATABASE_URL: usuário "minhacorretora", dono das tabelas.
// A aplicação usa DATABASE_URL (usuário "minhacorretora_app", só dados) em backend/src/lib/prisma.ts.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// O .env fica na raiz do projeto (um nível acima de db/).
// Variáveis já definidas no terminal têm prioridade (dotenv não sobrescreve).
for (const caminho of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../.env")]) {
  if (existsSync(caminho)) {
    config({ path: caminho, quiet: true });
    break;
  }
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    // Dados iniciais (setores, perfis, telas, integrações...) ficam
    // dentro das próprias migrations, não num seed separado.
    path: "prisma/migrations",
  },
  datasource: {
    url: env("MIGRATE_DATABASE_URL"),
  },
});
