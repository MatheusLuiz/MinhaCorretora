/**
 * Teste de integração: Better Auth + Prisma + auditoria.
 * Rodar SEMPRE contra um banco de teste (nunca o minhacorretora), de dentro de backend/:
 *
 *   $env:DATABASE_URL = "postgresql://minhacorretora_app:SENHA@localhost:5432/minhacorretora_dev"
 *   npm run testar:auth
 */
import { auth } from '../src/config/auth';
import { comUsuario } from '../src/util/auditoria';
import { prisma } from '../src/config/prisma';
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

async function main() {
  const email = `teste.${Date.now()}@minhacorretora.test`;
  const senha = 'Senha-forte-123';
  const h = new Headers({ 'x-forwarded-for': '10.1.2.3', 'user-agent': 'teste-script' });

  // 1. Cadastro público fechado (disableSignUp): ninguém se cadastra sozinho
  let cadastroFechado = false;
  try {
    await auth.api.signUpEmail({ body: { name: 'Intruso', email: `x.${email}`, password: senha }, headers: h });
  } catch {
    cadastroFechado = true;
  }
  confere('cadastro público está fechado', cadastroFechado);

  // Usuário criado como o administrador cria (mesmo caminho da tela Usuários)
  let user = await prisma.$transaction((tx) => criarUsuario(tx, { nome: 'Usuário Teste', email, senha, perfilId: null, setorId: null }));

  // 2. Senha só em auth.account
  const conta = await prisma.account.findFirst({ where: { userId: user.id } });
  confere('senha (hash) gravada em auth.account', !!conta?.password && conta.password !== senha);
  const colunasUser = Object.keys(user);
  confere('auth.user não tem coluna de senha', !colunasUser.some((c) => /pass|senha/i.test(c)), colunasUser);

  // 3. Login errado e certo
  try {
    await auth.api.signInEmail({ body: { email, password: 'errada' }, headers: h });
    confere('login com senha errada é recusado', false);
  } catch {
    confere('login com senha errada é recusado', true);
  }
  const login = await auth.api.signInEmail({ body: { email, password: senha }, headers: h, returnHeaders: true });
  const cookie = login.headers.get('set-cookie') ?? '';
  confere('login correto devolve cookie de sessão', cookie.includes('session_token'));

  // 4. Logout
  const hLogout = new Headers(h);
  hLogout.set('cookie', cookie.split(';')[0]);
  await auth.api.signOut({ headers: hLogout });

  const eventos = await prisma.log_acesso.findMany({
    where: { email },
    orderBy: { id: 'asc' },
    select: { evento: true, usuario_id: true, ip: true, user_agent: true },
  });
  const tipos = eventos.map((e) => e.evento);
  confere(
    'log_acesso: falha_login, login, logout',
    ['falha_login', 'login', 'logout'].every((t) => tipos.includes(t)),
    tipos,
  );
  confere(
    'log_acesso guarda IP e user-agent',
    eventos.every((e) => e.ip === '10.1.2.3' && e.user_agent === 'teste-script'),
  );

  // 5. comUsuario -> auditoria com usuário e IP
  const seg = await comUsuario({ usuarioId: user.id, ip: '10.9.9.9' }, (tx) =>
    tx.seguradora.create({ data: { nome: `Seg ${Date.now()}`, cnpj: '11.444.777/0001-61' } }),
  );
  const log = await prisma.log_auditoria.findFirst({
    where: { tabela: 'seguradora', registro_id: String(seg.id), acao: 'INSERT' },
  });
  confere('comUsuario: auditoria com usuario_id e ip', log?.usuario_id === user.id && log?.ip === '10.9.9.9', {
    usuario_id: log?.usuario_id,
    ip: log?.ip,
  });

  // 6. set_config não vaza para fora da transação
  const [fora] = await prisma.$queryRaw<{ v: string | null }[]>`SELECT current_setting('app.usuario_id', true) AS v`;
  confere('usuario_id não vaza para a próxima consulta', !fora?.v, fora?.v);

  // 7. Usuário sem perfil não vê tela; com Administrador vê
  const [sem] = await prisma.$queryRaw<{ pode: boolean }[]>`SELECT acesso.fn_usuario_pode(${user.id}, 'pessoa', 'visualizar') AS pode`;
  confere('usuário novo (sem perfil) não acessa telas', sem?.pode === false);
  const admin = await prisma.perfil.findUniqueOrThrow({ where: { nome: 'Administrador' } });
  await comUsuario({ usuarioId: user.id }, (tx) => tx.user.update({ where: { id: user!.id }, data: { perfilId: admin.id } }));
  const [com] = await prisma.$queryRaw<{ pode: boolean }[]>`SELECT acesso.fn_usuario_pode(${user.id}, 'pessoa', 'visualizar') AS pode`;
  confere('com perfil Administrador acessa', com?.pode === true);

  const viaView = await prisma.vw_usuario_permissao.count({ where: { usuario_id: user.id } });
  confere('view vw_usuario_permissao via Prisma Client', viaView === 11, viaView);

  console.log(falhas === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${falhas} TESTE(S) FALHARAM`);
  await prisma.$disconnect();
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
