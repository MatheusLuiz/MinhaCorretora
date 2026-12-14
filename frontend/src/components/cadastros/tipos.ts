/** Espelho do que o backend devolve em GET /api/cadastros/:recurso/definicao. */

export type TipoCampo =
  'texto' | 'texto_longo' | 'numero' | 'booleano' | 'selecao' | 'multisselecao' | 'referencia' | 'cnpj' | 'cpf' | 'cep' | 'url' | 'data' | 'detalhe_ligacao';

/** Coluna de um campo detalhe_ligacao (ex.: comissão de cada ramo da seguradora). */
export interface ColunaDetalhe {
  nome: string;
  rotulo: string;
  tipo: 'percentual' | 'booleano' | 'referencia';
  maximo?: number;
  /** booleano: só marca com esta coluna preenchida */
  exige?: string;
  referencia?: { recurso: string };
  ajuda?: string;
}

export interface OpcaoCampo {
  valor: string | number;
  rotulo: string;
}

export interface Campo {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  max?: number;
  minimo?: number;
  maximo?: number;
  opcoes?: OpcaoCampo[];
  referencia?: { recurso: string; relacao: string; exibir: string };
  listar?: boolean;
  ajuda?: string;
  padrao?: string | number | boolean | (string | number)[];
  /** consulta automática ao digitar (variável "Consulta de CEP por API" ligada) */
  consulta?: 'ibge_municipio' | 'cep';
  /** preenchido pela consulta; não editável */
  travado?: boolean;
  /** multisseleção gravada em tabela de ligação (ex.: ramos da seguradora): vira lista com interruptores */
  ligacao?: unknown;
  /** detalhe_ligacao: colunas de cada item marcado no campo `campoLigacao` (uma linha por item) */
  detalhe?: { campoLigacao: string; colunas: ColunaDetalhe[] };
}

export interface Definicao {
  chave: string;
  titulo: string;
  singular: string;
  campos: Campo[];
  /** Formulário em abas: cada aba lista os nomes dos campos dela (sem = tudo numa página). */
  abas?: { rotulo: string; campos: string[] }[];
  permissoes: { incluir: boolean; editar: boolean; excluir: boolean };
  controles: { cepApi: boolean };
}

export type Registro = Record<string, unknown> & { id: number | string; ativo?: boolean };

export interface Pagina<T> {
  itens: T[];
  total: number;
  pagina: number;
  tamanhoPagina: number;
}
