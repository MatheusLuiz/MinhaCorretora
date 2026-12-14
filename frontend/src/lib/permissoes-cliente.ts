'use client';

import { useEffect, useState } from 'react';

import { api } from '@/lib/api-cliente';

export interface PermissaoTela {
  codigo: string;
  visualizar: boolean;
  incluir: boolean;
  editar: boolean;
  excluir: boolean;
}

interface Minhas {
  administrador: boolean;
  telas: PermissaoTela[];
}

let cache: Promise<Minhas> | null = null;

/** Permissões do usuário logado (uma chamada por carregamento da página). Só para mostrar/esconder botões: quem decide é o backend. */
function minhas(): Promise<Minhas> {
  cache ??= api<Minhas>('/api/permissoes/minhas').catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}

const NENHUMA: PermissaoTela = { codigo: '', visualizar: false, incluir: false, editar: false, excluir: false };

export function usePermissaoTela(codigo: string): PermissaoTela | null {
  const [p, setP] = useState<PermissaoTela | null>(null);
  useEffect(() => {
    let cancelado = false;
    minhas()
      .then((m) => !cancelado && setP(m.telas.find((t) => t.codigo === codigo) ?? { ...NENHUMA, codigo }))
      .catch(() => !cancelado && setP({ ...NENHUMA, codigo }));
    return () => {
      cancelado = true;
    };
  }, [codigo]);
  return p;
}

/** O usuário logado tem perfil administrador? (só ele libera permissões extras para um usuário) */
export function useSouAdministrador(): boolean {
  const [adm, setAdm] = useState(false);
  useEffect(() => {
    let cancelado = false;
    minhas()
      .then((m) => !cancelado && setAdm(m.administrador === true))
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, []);
  return adm;
}
