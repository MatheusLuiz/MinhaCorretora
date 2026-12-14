import Fastify from 'fastify';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { registrarTratadorDeErros } from './hooks/erros';
import { rotasCadastros } from './registries/rotas';
import { rotasArquivos } from './routes/arquivos';
import { rotasAuditoria } from './routes/auditoria';
import { rotasAuth } from './routes/auth';
import { rotasClientes } from './routes/clientes';
import { rotasClientesConsulta } from './routes/clientes-consulta';
import { rotasDashboardProjecao } from './routes/dashboard-projecao';
import { rotasDashboardComparativo } from './routes/dashboard-comparativo';
import { rotasDashboardSemVinculo } from './routes/dashboard-sem-vinculo';
import { rotasCotacoes } from './routes/cotacoes';
import { rotasImportacaoPendente } from './routes/importacao-pendente';
import { rotasPendencias } from './routes/pendencias';
import { rotasRelatorios } from './routes/relatorios';
import { rotasAtendimentos } from './routes/atendimentos';
import { rotasVeiculos } from './routes/veiculos';
import { rotasDocumentos } from './routes/documentos';
import { rotasEnderecos } from './routes/enderecos';
import { rotasImportacao } from './routes/importacao';
import { rotasInicio } from './routes/inicio';
import { rotasPerfis } from './routes/perfis';
import { rotasSistema } from './routes/sistema';
import { rotasUsuarios } from './routes/usuarios';
import { mascararDocumentos } from './util/formatos';

const app = Fastify({
  logger: {
    level: env.PRODUCAO ? 'info' : 'debug',
    // CPF/CNPJ na URL (consulta de documento, busca) não vai inteiro para o log: 529***25 (01/12/2026).
    serializers: {
      req: (req) => ({ method: req.method, url: mascararDocumentos(req.url), remoteAddress: req.ip }),
    },
  },
  // A API fica atrás do frontend (Next repassa /api/*): request.ip usa x-forwarded-for.
  trustProxy: true,
});

// JSON com corpo VAZIO é aceito (ex.: DELETE com content-type: application/json).
// O parser padrão do Fastify recusa com 400, o que quebraria exclusões vindas do navegador.
app.removeContentTypeParser('application/json');
// Só JSON (01/12/2026, revisão de segurança): text/plain é o tipo que outro site consegue mandar sem
// preflight do navegador (CSRF). O cookie SameSite=Lax já barra; isto fecha a porta também aqui (415).
app.removeContentTypeParser('text/plain');
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, corpo, pronto) => {
  const texto = typeof corpo === 'string' ? corpo : corpo.toString();
  if (!texto.trim()) return pronto(null, undefined);
  try {
    pronto(null, JSON.parse(texto));
  } catch {
    pronto(Object.assign(new Error('JSON inválido no corpo da requisição.'), { statusCode: 400 }), undefined);
  }
});

// Ids BIGINT (logs) viram texto no JSON: JSON.stringify não sabe serializar BigInt.
app.setReplySerializer((payload) => JSON.stringify(payload, (_chave, valor) => (typeof valor === 'bigint' ? valor.toString() : valor)));

// Cabeçalhos de segurança da API (01/12/2026). Os do next.config.ts valem para as telas, mas a resposta de
// /api/* repassada pelo Next vem daqui: o navegador não "adivinha" o tipo (downloads), a resposta não é
// aberta em iframe e dado de cliente não fica no cache do navegador.
app.addHook('onSend', async (_request, reply) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
});

// Antes das rotas: os plugins herdam o tratador no registro.
registrarTratadorDeErros(app);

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
await app.register(rotasDashboardProjecao);
await app.register(rotasDashboardComparativo);
await app.register(rotasDashboardSemVinculo);
await app.register(rotasInicio);
await app.register(rotasCotacoes);
await app.register(rotasImportacaoPendente);
await app.register(rotasPendencias);
await app.register(rotasRelatorios);
await app.register(rotasAtendimentos);
await app.register(rotasVeiculos);
await app.register(rotasImportacao);
await app.register(rotasArquivos);

const encerrar = async () => {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);

await app.listen({ host: env.HOST, port: env.PORT });
