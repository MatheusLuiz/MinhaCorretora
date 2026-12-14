import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';

/**
 * Chamadas ao backend feitas pelo SERVIDOR do Next (Server Components,
 * Server Actions). Repassa o cookie do usuário para o backend saber quem é.
 * Componentes no navegador usam fetch("/api/...") direto (vai pelo rewrite).
 */
const BACKEND_URL = process.env.BACKEND_URL ?? 'http://127.0.0.1:3333';

export async function apiServidor<T>(caminho: string, init?: RequestInit): Promise<{ status: number; dados: T | null }> {
  const h = await headers();
  const repassar = new Headers(init?.headers);
  const cookie = h.get('cookie');
  if (cookie) repassar.set('cookie', cookie);
  const ip = h.get('x-forwarded-for');
  if (ip) repassar.set('x-forwarded-for', ip);

  const resposta = await fetch(`${BACKEND_URL}${caminho}`, { ...init, headers: repassar, cache: 'no-store' });
  const dados = resposta.headers.get('content-type')?.includes('application/json') ? ((await resposta.json()) as T) : null;
  return { status: resposta.status, dados };
}

export type MinhasPermissoes = {
  usuario: { id: string; nome: string; email: string; tema: string | null; trocarSenha: boolean };
  perfil: string | null;
  /** Perfil administrador: só ele exclui e libera permissões extras para um usuário. */
  administrador: boolean;
  setor: string | null;
  /** Rotas marcadas com estrela no menu (atalhos do Início), na ordem em que foram marcadas. */
  atalhos: string[];
  /** rota null = opção do modal Configurações */
  telas: { codigo: string; nome: string; rota: string | null; grupo: string; visualizar: boolean; incluir: boolean; editar: boolean; excluir: boolean }[];
};

/**
 * Sessão + permissões do usuário logado, ou null se não estiver logado.
 * cache(): layout e página pedem na mesma requisição -> uma chamada só ao backend.
 */
export const minhasPermissoes = cache(async (): Promise<MinhasPermissoes | null> => {
  const { status, dados } = await apiServidor<MinhasPermissoes>('/api/permissoes/minhas');
  return status === 200 ? dados : null;
});
