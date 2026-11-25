import Fastify from "fastify";
import { env } from "./env";
import { prisma } from "./lib/prisma";
import { rotasCadastros } from "./cadastros/rotas";
import { rotasAuditoria } from "./rotas/auditoria";
import { rotasAuth } from "./rotas/auth";
import { rotasClientes } from "./rotas/clientes";
import { rotasClientesConsulta } from "./rotas/clientes-consulta";
import { rotasDashboardVendas } from "./rotas/dashboard-vendas";
import { rotasDashboardProjecao } from "./rotas/dashboard-projecao";
import { rotasDashboardComparativo } from "./rotas/dashboard-comparativo";
import { rotasCotacoes } from "./rotas/cotacoes";
import { rotasImportacaoPendente } from "./rotas/importacao-pendente";
import { rotasPendencias } from "./rotas/pendencias";
import { rotasRelatorios } from "./rotas/relatorios";
import { rotasAtendimentos } from "./rotas/atendimentos";
import { rotasVeiculos } from "./rotas/veiculos";
import { rotasDocumentos } from "./rotas/documentos";
import { rotasEnderecos } from "./rotas/enderecos";
import { rotasImportacao } from "./rotas/importacao";
import { rotasPerfis } from "./rotas/perfis";
import { rotasSistema } from "./rotas/sistema";
import { rotasUsuarios } from "./rotas/usuarios";

const app = Fastify({
  logger: { level: env.PRODUCAO ? "info" : "debug" },
  // A API fica atrás do frontend (Next repassa /api/*): request.ip usa x-forwarded-for.
  trustProxy: true,
});

// JSON com corpo VAZIO é aceito (ex.: DELETE com content-type: application/json).
// O parser padrão do Fastify recusa com 400, o que quebraria exclusões vindas do navegador.
app.removeContentTypeParser("application/json");
app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, corpo, pronto) => {
  const texto = typeof corpo === "string" ? corpo : corpo.toString();
  if (!texto.trim()) return pronto(null, undefined);
  try {
    pronto(null, JSON.parse(texto));
  } catch {
    pronto(Object.assign(new Error("JSON inválido no corpo da requisição."), { statusCode: 400 }), undefined);
  }
});

// Ids BIGINT (logs) viram texto no JSON: JSON.stringify não sabe serializar BigInt.
app.setReplySerializer((payload) => JSON.stringify(payload, (_chave, valor) => (typeof valor === "bigint" ? valor.toString() : valor)));

await app.register(rotasAuth);
await app.register(rotasSistema);
await app.register(rotasCadastros);
await app.register(rotasUsuarios);
await app.register(rotasPerfis);
await app.register(rotasAuditoria);
await app.register(rotasEnderecos);
await app.register(rotasDocumentos);
await app.register(rotasClientes);
await app.register(rotasClientesConsulta);
await app.register(rotasDashboardVendas);
await app.register(rotasDashboardProjecao);
await app.register(rotasDashboardComparativo);
await app.register(rotasCotacoes);
await app.register(rotasImportacaoPendente);
await app.register(rotasPendencias);
await app.register(rotasRelatorios);
await app.register(rotasAtendimentos);
await app.register(rotasVeiculos);
await app.register(rotasImportacao);

const encerrar = async () => {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", encerrar);
process.on("SIGTERM", encerrar);

await app.listen({ host: env.HOST, port: env.PORT });
