/** Histórico da importação: colunas, filtros do funil e o que cada linha mostra (só dados e funções puras). */
import { NOME_SISTEMA, SITUACAO_ENVIO, type LinhaHistorico } from './comum';

/** Colunas do histórico (ordenar e filtrar pelo ícone de funil de cada cabeçalho, 01/12/2026). */
export type ColunaHist = 'quando' | 'origem' | 'oque' | 'arquivo' | 'situacao' | 'resultado' | 'quem';

/** Filtros "Personalizado" de cada coluna. Lista null = todos os valores marcados (sem filtro). */
export interface FiltrosHistorico {
  /** AAAA-MM-DD (de/até, inclusive) */
  de: string;
  ate: string;
  origem: string[] | null;
  oque: string[] | null;
  arquivo: string;
  situacao: string[] | null;
  quem: string[] | null;
}
export const FILTROS_VAZIOS: FiltrosHistorico = { de: '', ate: '', origem: null, oque: null, arquivo: '', situacao: null, quem: null };

/** O que cada coluna mostra, para filtrar e ordenar. */
export interface CamposLinha {
  quando: string;
  dia: string;
  origens: string[];
  oque: 'Produção' | 'Comissão';
  arquivo: string;
  situacao: string;
  /** apólices (produção) ou bytes (comissão) */
  resultado: number;
  quem: string;
}

/** Valor de uma coluna para ordenar. */
export function valorOrdem(c: CamposLinha, col: ColunaHist): string | number {
  switch (col) {
    case 'quando':
      return c.quando;
    case 'origem':
      return c.origens.join(', ');
    case 'resultado':
      return c.resultado;
    default:
      return c[col];
  }
}

/** Dia no fuso do navegador (o filtro de data compara com o que aparece na coluna Quando). */
function diaLocal(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function camposDaLinha(l: LinhaHistorico): CamposLinha {
  if (l.tipo === 'importacao') {
    const enviados = l.h.arquivos.filter((a) => !a.reaproveitado);
    return {
      quando: l.h.criado_em,
      dia: diaLocal(l.h.criado_em),
      origens: (['quiver', 'teleport'] as const).filter((s) => enviados.some((a) => a.sistema === s)).map((s) => NOME_SISTEMA[s]),
      oque: 'Produção',
      arquivo: enviados.map((a) => a.nome).join(' '),
      situacao: l.h.situacao === 'erro' ? 'Erro' : 'Concluída',
      resultado: l.h.numeros?.apolices ?? 0,
      quem: l.h.usuario,
    };
  }
  return {
    quando: l.e.enviado_em,
    dia: diaLocal(l.e.enviado_em),
    origens: [l.e.seguradora],
    oque: 'Comissão',
    arquivo: l.e.nome,
    situacao: SITUACAO_ENVIO[l.e.situacao],
    resultado: l.e.tamanho,
    quem: l.e.usuario,
  };
}
