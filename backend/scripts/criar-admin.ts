/**
 * Cria um usuário com perfil Administrador (ou promove um existente).
 * Usa o banco do .env (DATABASE_URL). Rodar na raiz do projeto:
 *
 *   npm run criar-admin -w backend
 *
 * Pede nome, e-mail e senha no terminal (a senha não aparece na tela).
 * Sem perguntas: defina ADMIN_EMAIL, ADMIN_NOME e ADMIN_SENHA antes de rodar.
 * A senha é gravada pelo Better Auth (hash em auth.account), nunca em texto.
 */
import { createInterface } from 'node:readline';
import { prisma } from '../src/config/prisma';
import { criarUsuario, validarSenha } from '../src/services/usuarios';

function perguntar(texto: string, oculto = false): Promise<string> {
  return new Promise((resolver) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) {
      // Não ecoa o que é digitado.
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
        if (s.includes(texto)) process.stdout.write(s);
      };
    }
    rl.question(texto, (resposta) => {
      rl.close();
      if (oculto) process.stdout.write('\n');
      resolver(resposta.trim());
    });
  });
}

async function main() {
  const banco = new URL(process.env.DATABASE_URL ?? 'postgresql://x/?').pathname.slice(1);
  console.log(`\nCriar administrador no banco "${banco}"\n`);

  const email = (process.env.ADMIN_EMAIL ?? (await perguntar('E-mail: '))).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('E-mail inválido.');

  const admin = await prisma.perfil.findUniqueOrThrow({ where: { nome: 'Administrador' } });
  let usuario = await prisma.user.findUnique({ where: { email } });

  if (usuario) {
    console.log(`Usuário já existe (${usuario.name}). Só vou atribuir o perfil Administrador.`);
  } else {
    const nome = process.env.ADMIN_NOME ?? (await perguntar('Nome: '));
    if (!nome) throw new Error('Nome obrigatório.');
    const senha = validarSenha(process.env.ADMIN_SENHA ?? (await perguntar('Senha (mín. 12, com maiúscula, minúscula, número e caractere especial): ', true)));
    const confirma = process.env.ADMIN_SENHA ?? (await perguntar('Repita a senha: ', true));
    if (senha !== confirma) throw new Error('As senhas não conferem.');

    // O cadastro público do Better Auth está desligado: cria direto (mesmo hash do login).
    usuario = await prisma.$transaction((tx) => criarUsuario(tx, { nome, email, senha, perfilId: admin.id, setorId: null, trocarSenha: false }));
  }

  // Sem comUsuario: na auditoria esta mudança aparece com usuario_id vazio (= feita pelo sistema).
  await prisma.user.update({ where: { id: usuario.id }, data: { perfilId: admin.id, ativo: true } });
  console.log(`\nPronto: ${email} agora é Administrador. Entre em http://localhost:3000/login\n`);
}

main()
  .catch((e) => {
    console.error('\nErro:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
