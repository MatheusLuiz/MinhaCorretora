import { useEffect, useState } from 'react';

import { api } from '@/lib/api-cliente';

/** Rótulos e cores comuns de atendimentos e sinistros (menu Atendimentos e ficha do cliente). */

export const CANAIS: { valor: string; rotulo: string }[] = [
  { valor: 'telefone', rotulo: 'Telefone' },
  { valor: 'whatsapp', rotulo: 'WhatsApp' },
  { valor: 'email', rotulo: 'E-mail' },
  { valor: 'presencial', rotulo: 'Presencial' },
  { valor: 'outro', rotulo: 'Outro' },
];
export const rotuloCanal = (v: string) => CANAIS.find((c) => c.valor === v)?.rotulo ?? v;

export const STATUS: { valor: string; rotulo: string; classe: string }[] = [
  { valor: 'aberto', rotulo: 'Aberto', classe: 'etiqueta--atencao' },
  { valor: 'em_andamento', rotulo: 'Em andamento', classe: 'etiqueta--atencao' },
  { valor: 'concluido', rotulo: 'Concluído', classe: 'etiqueta--ok' },
  { valor: 'cancelado', rotulo: 'Cancelado', classe: 'etiqueta--tranquilo' },
];
export const rotuloStatus = (v: string) => STATUS.find((s) => s.valor === v)?.rotulo ?? v;
export const classeStatus = (v: string) => STATUS.find((s) => s.valor === v)?.classe ?? 'etiqueta--tranquilo';

/** Produto ativo do cliente (apólice vigente). */
export interface ProdutoAtivo {
  id: number;
  numero: string | null;
  seguradora: string;
  ramo: string;
  inicio: string;
  fim: string;
}

export const rotuloProduto = (p: ProdutoAtivo) =>
  `${p.ramo} · ${p.seguradora}${p.numero ? ` · nº ${p.numero}` : ''} · até ${p.fim.split('-').reverse().join('/')}`;

export const dataHora = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};

/** Listas cadastradas em Configurações › Atendimento (assuntos e tipos de sinistro ativos). */
export interface OpcoesAtendimento {
  assuntos: { id: number; nome: string; descricao: string | null; abreSinistro: boolean }[];
  tiposSinistro: { id: number; nome: string }[];
}

let cacheOpcoes: Promise<OpcoesAtendimento> | null = null;

/** Carrega uma vez por página (Configurações mudou? recarregar a tela). */
export function useOpcoesAtendimento(): OpcoesAtendimento | null {
  const [opcoes, setOpcoes] = useState<OpcoesAtendimento | null>(null);
  useEffect(() => {
    let vivo = true;
    cacheOpcoes ??= api<OpcoesAtendimento>('/api/atendimentos/opcoes').catch((e) => {
      cacheOpcoes = null;
      throw e;
    });
    cacheOpcoes.then((o) => vivo && setOpcoes(o)).catch(() => vivo && setOpcoes({ assuntos: [], tiposSinistro: [] }));
    return () => {
      vivo = false;
    };
  }, []);
  return opcoes;
}

/** "2027-05-30" → "30/05/2027" */
export const formatarFim = (iso: string) => iso.split('-').reverse().join('/');
