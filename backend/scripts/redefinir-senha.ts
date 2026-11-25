/**
 * Redefine a senha de login de um usuário existente.
 * Usa o banco do .env (DATABASE_URL). Rodar na raiz do projeto:
 *
 *   npm run redefinir-senha -w backend -- email@minhacorretora.com.br
 *
 * Gera uma senha provisória aleatória e mostra UMA vez no terminal.
 * A senha é gravada pelo Better Auth (hash em auth.account), nunca em texto.
 * As sessões abertas desse usuário são encerradas.
 */
import { randomBytes } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { definirSenha } from "../src/lib/usuarios";

/** 12 caracteres sem letras/números que se confundem (0/O, 1/l/I). */
function senhaProvisoria(): string {
  const alfabeto = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(randomBytes(12), (b) => alfabeto[b % alfabeto.length]).join("");
}

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!email) throw new Error("Informe o e-mail: npm run redefinir-senha -w backend -- email@dominio");

  const usuario = await prisma.user.findUnique({ where: { email } });
  if (!usuario) throw new Error(`Usuário ${email} não existe.`);

  const senha = senhaProvisoria();
  // Sem comUsuario: na auditoria aparece como feita pelo sistema (auth.account nem é auditada).
  await prisma.$transaction(async (tx) => {
    await definirSenha(tx, usuario.id, senha);
    await tx.session.deleteMany({ where: { userId: usuario.id } });
  });

  console.log(`\nSenha de ${email} redefinida.`);
  console.log(`Senha provisória: ${senha}`);
  console.log(`Entre em http://localhost:3000/login${usuario.ativo ? "" : "  (ATENÇÃO: usuário está desabilitado)"}\n`);
}

main()
  .catch((e) => {
    console.error("\nErro:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
