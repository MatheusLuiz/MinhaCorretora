import { randomBytes } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import { auth } from '../config/auth';
import { ErroNegocio } from '../util/erros';
import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';

/** Id no mesmo formato do Better Auth (32 caracteres alfanuméricos). */
export function novoId(): string {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(32), (b) => alfabeto[b % alfabeto.length]).join('');
}

/** Senha fora das regras (mensagem pronta para a tela). */
/** Senha fora da regra: 400 { erro: 'invalido', mensagem }. */
export class ErroSenha extends ErroNegocio {
  constructor(mensagem: string) {
    super(mensagem, 400, 'invalido');
  }
}

/**
 * Regra de senha (usuário, 07/12/2026): no mínimo 12 caracteres, com letra maiúscula, letra minúscula, número e
 * caractere especial. Vale para toda senha nova (cadastro, redefinição e troca); as atuais continuam entrando até a
 * próxima troca. A mesma lista está em frontend/src/lib/regra-senha.ts (dicas da tela).
 */
export const REGRAS_SENHA: { rotulo: string; ok: (s: string) => boolean }[] = [
  { rotulo: 'no mínimo 12 caracteres', ok: (s) => s.length >= 12 },
  { rotulo: 'uma letra maiúscula', ok: (s) => /\p{Lu}/u.test(s) },
  { rotulo: 'uma letra minúscula', ok: (s) => /\p{Ll}/u.test(s) },
  { rotulo: 'um número', ok: (s) => /\d/.test(s) },
  { rotulo: 'um caractere especial (ex.: ! @ # $ % - _)', ok: (s) => /[^\p{L}\p{N}\s]/u.test(s) },
];

export function validarSenha(senha: unknown): string {
  if (typeof senha !== 'string') throw new ErroSenha('Informe a senha.');
  if (senha.length > 128) throw new ErroSenha('A senha pode ter no máximo 128 caracteres.');
  const faltam = REGRAS_SENHA.filter((r) => !r.ok(senha)).map((r) => r.rotulo);
  if (faltam.length) throw new ErroSenha(`A senha precisa ter: ${faltam.join(', ')}.`);
  return senha;
}

/** Senha provisória aleatória que já cumpre a regra (sem 0/O, 1/l/I, que se confundem). */
export function gerarSenhaProvisoria(): string {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  for (;;) {
    const s = `MinhaCorretora-${Array.from(randomBytes(12), (b) => alfabeto[b % alfabeto.length]).join('')}`;
    if (REGRAS_SENHA.every((r) => r.ok(s))) return s;
  }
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
  /** Senha provisória (padrão): troca obrigatória no 1º login. false = a pessoa digitou a própria senha (criar-admin). */
  trocarSenha?: boolean;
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
    data: {
      id,
      name: d.nome,
      email: d.email.toLowerCase(),
      emailVerified: false,
      perfilId: d.perfilId,
      setorId: d.setorId,
      ativo: true,
      trocarSenha: d.trocarSenha ?? true,
    },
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

// ─────────────────────────── Tela Configurações › Acessos › Usuários ───────────────────────────
/*
 * Regras de segurança:
 *  - ninguém desabilita, exclui ou troca o perfil de si mesmo (evita se trancar fora);
 *  - desabilitar encerra as sessões abertas do usuário na hora;
 *  - a senha nunca volta para a tela (só o hash fica em auth.account).
 */

/** Dado inválido no formulário de usuário (responde 400 { erro: 'invalido' }). */
export class ErroValidacao extends ErroNegocio {
  constructor(mensagem: string) {
    super(mensagem, 400, 'invalido');
  }
}

/** Quem está operando a tela (para as travas de "si mesmo"). */
export interface Operador {
  id: string;
  perfilId?: number | null;
}

function texto(v: unknown, rotulo: string, max: number, obrigatorio = true): string | null {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (!t) {
    if (obrigatorio) throw new ErroValidacao(`Preencha "${rotulo}".`);
    return null;
  }
  if (t.length > max) throw new ErroValidacao(`"${rotulo}" pode ter no máximo ${max} caracteres.`);
  return t;
}

function email(v: unknown): string {
  const e = texto(v, 'E-mail', 254)!.toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new ErroValidacao('E-mail inválido.');
  return e;
}

function idOpcional(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErroValidacao('Seleção inválida.');
  return n;
}

function proibirSiMesmo(id: string, operador: Operador, acao: string) {
  if (id === operador.id) throw new ErroValidacao(`Você não pode ${acao} o seu próprio usuário.`);
}

export async function listarUsuarios(q: { busca?: string; situacao?: string }, operador: Operador) {
  const where: Record<string, unknown> = {};
  if (q.situacao === 'ativos') where.ativo = true;
  if (q.situacao === 'desabilitados') where.ativo = false;
  const busca = q.busca?.trim();
  if (busca) where.OR = [{ name: { contains: busca, mode: 'insensitive' } }, { email: { contains: busca, mode: 'insensitive' } }];

  const usuarios = await prisma.user.findMany({
    where,
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      email: true,
      ativo: true,
      perfilId: true,
      setorId: true,
      createdAt: true,
      trocarSenha: true,
      perfil: { select: { nome: true } },
      setor: { select: { nome: true } },
    },
  });
  return {
    eu: operador.id,
    itens: usuarios.map((u) => ({
      id: u.id,
      nome: u.name,
      email: u.email,
      ativo: u.ativo,
      perfilId: u.perfilId,
      setorId: u.setorId,
      criadoEm: u.createdAt,
      /** Senha provisória: criada ou redefinida pelo administrador e ainda não trocada (07/12/2026: aparece na lista). */
      senhaProvisoria: u.trocarSenha,
      perfil: u.perfil?.nome ?? null,
      setor: u.setor?.nome ?? null,
    })),
  };
}

export async function cadastrarUsuario(b: Record<string, unknown>, contexto: ContextoAuditoria): Promise<{ id: string }> {
  const dados = {
    nome: texto(b.nome, 'Nome', 120)!,
    email: email(b.email),
    senha: validarSenha(b.senha),
    perfilId: idOpcional(b.perfilId),
    setorId: idOpcional(b.setorId),
  };
  const u = await comUsuario(contexto, (tx) => criarUsuario(tx, dados));
  return { id: u.id };
}

export async function alterarUsuario(id: string, b: Record<string, unknown>, operador: Operador, contexto: ContextoAuditoria) {
  const dados = { name: texto(b.nome, 'Nome', 120)!, email: email(b.email), perfilId: idOpcional(b.perfilId), setorId: idOpcional(b.setorId) };
  if (id === operador.id && dados.perfilId !== (operador.perfilId ?? null)) {
    throw new ErroValidacao('Você não pode trocar o seu próprio perfil.');
  }
  await comUsuario(contexto, (tx) => tx.user.update({ where: { id }, data: dados }));
  return { ok: true };
}

/** Habilita/desabilita. Desabilitar derruba todas as sessões do usuário. */
export async function alterarAtivo(id: string, ativoBruto: unknown, operador: Operador, contexto: ContextoAuditoria) {
  const ativo = ativoBruto === true;
  if (!ativo) proibirSiMesmo(id, operador, 'desabilitar');
  await comUsuario(contexto, async (tx) => {
    await tx.user.update({ where: { id }, data: { ativo } });
    if (!ativo) await tx.session.deleteMany({ where: { userId: id } }); // sai de todas as sessões
  });
  return { ok: true };
}

/** Redefine a senha. Redefinida por outra pessoa: derruba as sessões antigas desse usuário. */
export async function redefinirSenha(id: string, senhaBruta: unknown, operador: Operador, contexto: ContextoAuditoria) {
  const senha = validarSenha(senhaBruta);
  await comUsuario(contexto, async (tx) => {
    const existe = await tx.user.findUnique({ where: { id }, select: { id: true } });
    if (!existe) throw Object.assign(new Error('não encontrado'), { code: 'P2025' });
    await definirSenha(tx, id, senha);
    // Redefinida por outra pessoa: é provisória, o usuário troca no próximo login (04/12/2026).
    if (id !== operador.id) {
      await tx.user.update({ where: { id }, data: { trocarSenha: true } });
      await tx.session.deleteMany({ where: { userId: id } });
    }
  });
  return { ok: true };
}

/** Exclui. Sessões e conta de senha caem junto (ON DELETE CASCADE). Com apólices/cotações, o banco bloqueia (em uso). */
export async function excluirUsuario(id: string, operador: Operador, contexto: ContextoAuditoria) {
  proibirSiMesmo(id, operador, 'excluir');
  await comUsuario(contexto, (tx) => tx.user.delete({ where: { id } }));
}

/**
 * O próprio usuário troca a senha (04/12/2026: obrigatório no primeiro acesso, com a senha provisória). Confere a senha
 * atual, exige uma nova diferente, tira a marca de provisória e encerra as OUTRAS sessões dele (esta continua).
 */
export async function trocarMinhaSenha(usuarioId: string, sessaoId: string, atualBruta: unknown, novaBruta: unknown, contexto: ContextoAuditoria) {
  const nova = validarSenha(novaBruta);
  const atual = typeof atualBruta === 'string' ? atualBruta : '';
  const conta = await prisma.account.findFirst({ where: { userId: usuarioId, providerId: 'credential' }, select: { password: true } });
  const ctx = await auth.$context;
  if (!conta?.password || !(await ctx.password.verify({ hash: conta.password, password: atual }))) throw new ErroSenha('A senha atual não confere.');
  if (nova === atual) throw new ErroSenha('A nova senha precisa ser diferente da atual.');
  await comUsuario(contexto, async (tx) => {
    await definirSenha(tx, usuarioId, nova);
    await tx.user.update({ where: { id: usuarioId }, data: { trocarSenha: false } });
    await tx.session.deleteMany({ where: { userId: usuarioId, id: { not: sessaoId } } });
  });
  return { ok: true };
}
