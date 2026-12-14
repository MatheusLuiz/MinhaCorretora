/** Tipos e auxiliares da tela de importação (respostas da API, nomes de mês, tamanho, duração). */
import { mesAno } from '@/lib/formatos';

export interface Analise {
  nome: string;
  tamanho: number;
  modelo: string | null;
  sistema: 'quiver' | 'teleport' | null;
  linhas: number;
  meses: { mes: string; linhas: number }[];
  faltam: string[];
  erro: string | null;
}

export interface Numeros {
  apolices: number;
  quiver: number;
  soTeleport: number;
  teleportCasadas: number;
  teleport: number;
  clientes: number;
  rejeitados: number;
  canceladas: number;
  pendentes: number;
}

export interface Resultado {
  mes: string;
  simulacao: boolean;
  numeros: Numeros;
  gravado: Record<string, number> | null;
  relatorio: string[];
  /** Apólices que não entraram: CPF/CNPJ do cliente inválido no sistema de origem (08/12/2026). */
  docInvalido?: { cliente: string; doc: string; origem: string; codigo: string }[];
}

export interface ArquivoRegistro {
  nome: string;
  modelo: string | null;
  sistema: 'quiver' | 'teleport' | null;
  linhas?: number;
  /** Não foi enviado nesta importação: é o último guardado do mês (16/11/2026). */
  reaproveitado?: boolean;
  importado_em?: string;
}

export interface Modelo {
  id: number;
  nome: string;
  /** quiver | teleport | seg_<id> (seguradora, 24/11/2026) */
  sistema: string;
  sistemaNome: string;
  tipo: 'producao' | 'comissao';
  /** Comissão: o modelo já tem as colunas definidas (o importador da seguradora existe). */
  configurado: boolean;
  descricao: string | null;
  instrucoes: string | null;
  /** Extensões que o modelo lê (".pdf", ".txt"…); null = comissão ainda sem leitor, aceita o extrato como vier (03/12/2026). */
  formato: string[] | null;
}

/** Extensões de extrato aceitas quando a seguradora ainda não tem leitor (o arquivo fica guardado). */
export const FORMATOS_LIVRES = ['.csv', '.xlsx', '.xltx', '.xls', '.pdf', '.txt', '.do', '.htm', '.html'];

/** [".do", ".htm", ".html", ".xlsx"] → "DO, HTM, HTML ou XLSX" */
export const nomeFormato = (exts: string[]) => {
  const n = exts.map((e) => e.slice(1).toUpperCase());
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} ou ${n[n.length - 1]}` : (n[0] ?? '');
};

/** Relatório de comissão enviado (fica guardado até o modelo da seguradora ser configurado). */
export interface EnvioComissao {
  id: number;
  /** app.arquivo: baixar por /api/arquivos/:id/download */
  arquivo_id: number;
  nome: string;
  tamanho: number;
  situacao: 'aguardando' | 'importado' | 'descartado';
  observacao: string | null;
  enviado_em: string;
  seguradora: string;
  usuario: string;
}

/** Arquivo guardado em disco (app.arquivo). */
export interface ArquivoParaBaixar {
  id: number;
  nome: string;
  tamanho: number;
}

export const SITUACAO_ENVIO = { aguardando: 'Aguardando configuração', importado: 'Importado', descartado: 'Descartado' } as const;

export interface Final {
  id: number | null;
  mes: string;
  simular: boolean;
  arquivos: ArquivoRegistro[];
  segundos: number;
  resultado: Resultado | null;
  erro: string | null;
}

export interface Andamento {
  andamento: boolean;
  mes?: string;
  simular?: boolean;
  segundos?: number;
  meu?: boolean;
  arquivos?: ArquivoRegistro[];
  progresso?: { etapa: string; feito?: number; total?: number } | null;
  ultimo?: Final | null;
}

export interface ItemHistorico {
  id: number;
  mes: string;
  simulacao: boolean;
  situacao: 'concluida' | 'erro';
  arquivos: ArquivoRegistro[];
  numeros: Numeros | null;
  gravado: Record<string, number> | null;
  erro: string | null;
  duracao_ms: number | null;
  criado_em: string;
  usuario: string;
}

/** "2026-11" → "novembro/2026" */
export const nomeMes = (m: string) => mesAno(m).toLowerCase();
export const tamanho = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.round(b / 1024)} KB`);

export const NOME_SISTEMA = { quiver: 'Quiver', teleport: 'Teleport' } as const;

/** Etapas da janela de importação. */
export type Fase = 'lendo' | 'previa' | 'andamento' | 'fim';

/** Segundos para a janela de fim (com sucesso) fechar sozinha. */
export const FECHA_EM = 15;

/** Linhas por página no histórico (usuário, 01/12/2026: uma tela só, uma lista só, com páginas). */
export const POR_PAGINA = 10;

/** "75" → "1 min 15 s" */
export const duracao = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);

/** Linha do histórico: uma importação de produção ou um relatório de comissão enviado. */
export type LinhaHistorico = { tipo: 'importacao'; quando: string; h: ItemHistorico } | { tipo: 'comissao'; quando: string; e: EnvioComissao };

/** Números de página a mostrar: a 1ª, a última e as vizinhas da atual; "…" no meio. */
export function numerosPagina(pagina: number, paginas: number): (number | '…')[] {
  const lista: (number | '…')[] = [];
  for (let p = 1; p <= paginas; p++) {
    if (p === 1 || p === paginas || Math.abs(p - pagina) <= 1) lista.push(p);
    else if (lista[lista.length - 1] !== '…') lista.push('…');
  }
  return lista;
}
