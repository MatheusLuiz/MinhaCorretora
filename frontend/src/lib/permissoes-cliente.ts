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

let cache: Promise<PermissaoTela[]> | null = null;

/** Permissões do usuário logado (uma chamada por carregamento da página). Só para mostrar/esconder botões: quem decide é o backend. */
function minhas(): Promise<PermissaoTela[]> {
  cache ??= api<{ telas: PermissaoTela[] }>('/api/permissoes/minhas')
    .then((r) => r.telas)
    .catch((e) => {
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
      .then((telas) => !cancelado && setP(telas.find((t) => t.codigo === codigo) ?? { ...NENHUMA, codigo }))
      .catch(() => !cancelado && setP({ ...NENHUMA, codigo }));
    return () => {
      cancelado = true;
    };
  }, [codigo]);
  return p;
}
