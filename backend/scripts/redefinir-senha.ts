/**
 * Redefine a senha de login de um usuário existente.
 * Usa o banco do .env (DATABASE_URL). Rodar na raiz do projeto:
 *
 *   npm run redefinir-senha -w backend -- email@minhacorretora.com.br
 *
 * Gera uma senha provisória aleatória e mostra UMA vez no terminal.
 * A senha é gravada pelo Better Auth (hash em auth.account), nunca em texto.
 * As sessões abertas desse usuário são encerradas e a senha fica PROVISÓRIA (trocar_senha): no próximo login o
 * sistema obriga a trocar, igual à redefinição pela tela de Usuários (07/12/2026).
 */
import { prisma } from '../src/config/prisma';
import { definirSenha, gerarSenhaProvisoria } from '../src/services/usuarios';

async function main() {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!email) throw new Error('Informe o e-mail: npm run redefinir-senha -w backend -- email@dominio');

  const usuario = await prisma.user.findUnique({ where: { email } });
  if (!usuario) throw new Error(`Usuário ${email} não existe.`);

  const senha = gerarSenhaProvisoria();
  // Sem comUsuario: na auditoria aparece como feita pelo sistema (auth.account nem é auditada).
  await prisma.$transaction(async (tx) => {
    await definirSenha(tx, usuario.id, senha);
    await tx.session.deleteMany({ where: { userId: usuario.id } });
    await tx.user.update({ where: { id: usuario.id }, data: { trocarSenha: true } });
  });

  console.log(`\nSenha de ${email} redefinida.`);
  console.log(`Senha provisória: ${senha}  (no próximo login o sistema pede para trocar)`);
  console.log(`Entre em http://localhost:3000/login${usuario.ativo ? '' : '  (ATENÇÃO: usuário está desabilitado)'}\n`);
}

main()
  .catch((e) => {
    console.error('\nErro:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
