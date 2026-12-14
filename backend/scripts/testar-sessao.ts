/**
 * Teste da duração da sessão (01/12/2026: prazo fixo de SESSAO_HORAS a partir do login, sem renovar pelo uso).
 * Rodar SEMPRE contra um banco de teste (nunca o minhacorretora), de dentro de backend/:
 *
 *   $env:DATABASE_URL = "postgresql://minhacorretora_app:SENHA@localhost:5432/minhacorretora_dev"
 *   npm run testar:sessao
 *
 * Cria um usuário de teste, entra, confere o prazo, simula o tempo passando e apaga o que criou.
 */
import type { FastifyRequest } from 'fastify';
import { auth } from '../src/config/auth';
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { obterSessao } from '../src/hooks/permissao';
import { criarUsuario } from '../src/services/usuarios';

const url = process.env.DATABASE_URL ?? '';
if (!/\/minhacorretora_(teste|dev)(\?|$)/.test(url)) {
  console.error('Abortado: DATABASE_URL não aponta para minhacorretora_teste/minhacorretora_dev.');
  process.exit(1);
}

let falhas = 0;
function confere(nome: string, ok: boolean, detalhe?: unknown) {
  if (!ok) falhas++;
  console.log(`${ok ? 'OK    ' : 'FALHOU'} ${nome}${detalhe !== undefined ? ` -> ${JSON.stringify(detalhe)}` : ''}`);
}
const HORA = 3_600_000;

async function main() {
  const email = `sessao.${Date.now()}@minhacorretora.test`;
  const senha = 'Senha-forte-123';
  const user = await prisma.$transaction((tx) => criarUsuario(tx, { nome: 'Teste Sessão', email, senha, perfilId: null, setorId: null }));
  try {
    const login = await auth.api.signInEmail({
      body: { email, password: senha },
      headers: new Headers({ 'x-forwarded-for': '10.1.2.3' }),
      returnHeaders: true,
    });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    const requisicao = { headers: { cookie } } as unknown as FastifyRequest;
    const sessao = await prisma.session.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } });
    const horas = sessao ? (sessao.expiresAt.getTime() - sessao.createdAt.getTime()) / HORA : -1;
    confere(`sessão vale ${env.SESSAO_HORAS} h a partir do login`, Math.abs(horas - env.SESSAO_HORAS) < 0.01, { horas });
    const maxAge = /Max-Age=(\d+)/i.exec(login.headers.get('set-cookie') ?? '')?.[1];
    confere('cookie expira junto com a sessão', Number(maxAge) === env.SESSAO_HORAS * 3600, { maxAge });

    confere('sessão nova é aceita', !!(await obterSessao(requisicao)));

    // Uso não renova: com a sessão perto do fim, consultar não empurra o prazo.
    const quaseNoFim = new Date(Date.now() + 0.5 * HORA);
    await prisma.session.update({ where: { id: sessao!.id }, data: { expiresAt: quaseNoFim } });
    await auth.api.getSession({ headers: new Headers({ cookie }) });
    const depois = await prisma.session.findUnique({ where: { id: sessao!.id } });
    confere('usar o sistema não renova a sessão', depois!.expiresAt.getTime() === quaseNoFim.getTime());

    // Passou do prazo desde o login (inclusive sessão antiga, criada com 7 dias): recusada.
    await prisma.session.update({
      where: { id: sessao!.id },
      data: { createdAt: new Date(Date.now() - (env.SESSAO_HORAS + 1) * HORA), expiresAt: new Date(Date.now() + 5 * 24 * HORA) },
    });
    confere(`sessão com mais de ${env.SESSAO_HORAS} h desde o login é recusada (mesmo valendo 7 dias no banco)`, (await obterSessao(requisicao)) === null);
  } finally {
    await prisma.session.deleteMany({ where: { userId: user.id } });
    await prisma.account.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
  console.log(falhas === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${falhas} TESTE(S) FALHARAM`);
  await prisma.$disconnect();
  process.exit(falhas ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
