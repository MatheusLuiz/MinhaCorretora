import { randomBytes } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import { auth } from './auth';

/** Id no mesmo formato do Better Auth (32 caracteres alfanuméricos). */
export function novoId(): string {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(32), (b) => alfabeto[b % alfabeto.length]).join('');
}

/** Senha fora das regras (mensagem pronta para a tela). */
export class ErroSenha extends Error {}

export function validarSenha(senha: unknown): string {
  if (typeof senha !== 'string' || senha.length < 8) throw new ErroSenha('A senha precisa ter pelo menos 8 caracteres.');
  if (senha.length > 128) throw new ErroSenha('A senha pode ter no máximo 128 caracteres.');
  return senha;
}

/** Hash com o MESMO algoritmo que o Better Auth usa no login. */
export async function hashSenha(senha: string): Promise<string> {
  const ctx = await auth.$context;
  return ctx.password.hash(senha);
}

export interface DadosNovoUsuario {
  nome: string;
  email: string;
  senha: string;
  perfilId: number | null;
  setorId: number | null;
}

/**
 * Cria usuário + conta de senha (provider "credential", como o Better Auth faz).
 * Rode dentro de comUsuario() para a auditoria saber quem criou.
 * O cadastro público está desligado (disableSignUp): só o administrador cria usuários.
 */
export async function criarUsuario(tx: Prisma.TransactionClient, d: DadosNovoUsuario) {
  const id = novoId();
  const hash = await hashSenha(d.senha);
  const usuario = await tx.user.create({
    data: { id, name: d.nome, email: d.email.toLowerCase(), emailVerified: false, perfilId: d.perfilId, setorId: d.setorId, ativo: true },
  });
  await tx.account.create({ data: { id: novoId(), accountId: id, providerId: 'credential', userId: id, password: hash } });
  return usuario;
}

/** Troca a senha (cria a conta de senha se o usuário não tiver). */
export async function definirSenha(tx: Prisma.TransactionClient, usuarioId: string, senha: string) {
  const hash = await hashSenha(senha);
  const conta = await tx.account.findFirst({ where: { userId: usuarioId, providerId: 'credential' } });
  if (conta) await tx.account.update({ where: { id: conta.id }, data: { password: hash } });
  else await tx.account.create({ data: { id: novoId(), accountId: usuarioId, providerId: 'credential', userId: usuarioId, password: hash } });
}
