import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../env";
import { PrismaClient } from "../generated/prisma/client";

// Uma única instância por processo. Conecta com DATABASE_URL = minhacorretora_app (só dados, sem DDL).
export const prisma = new PrismaClient({
  // Sessão em UTC (11/11/2026): o adaptador do Prisma troca o fuso de toda data timestamptz por
  // +00:00, então ela tem de vir do banco em UTC. Com o fuso do banco (America/Sao_Paulo) toda hora
  // aparecia 3h a menos na tela. "Hoje" em SQL: use (now() AT TIME ZONE 'America/Sao_Paulo')::date.
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL, options: "-c TimeZone=UTC" }),
});
