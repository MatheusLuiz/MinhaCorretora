/** Quadro de cotações: tipos das respostas da API, colunas e auxiliares. */

export interface Item {
  id: number;
  data: string;
  status: string;
  cliente: { id: number; nome: string; documento: string };
  ramo: string;
  tipo: string;
  responsavel: string;
  seguradoras: number;
  cotadas: number;
  melhor: { seguradora: string; premio: number } | null;
  /** Cotação de renovação (ligada a uma apólice): pode voltar para "A renovar". */
  renovacao: boolean;
}

export interface Resposta {
  itens: Item[];
  total: number;
  pagina: number;
  tamanhoPagina: number;
  porStatus: Record<string, number>;
}

export interface Renovar {
  apoliceId: number;
  numero: string | null;
  cliente: { id: number; nome: string; documento: string };
  ramo: string;
  seguradora: string;
  fimVigencia: string;
  premio: number | null;
  responsavel: string | null;
  grupo: string | null;
}

export type Coluna = 'renovar' | 'Em andamento' | 'Aguardando retorno' | 'Fechada' | 'Perdida';

export const COLUNAS: { chave: Coluna; titulo: string; dica: string }[] = [
  { chave: 'renovar', titulo: 'A renovar', dica: 'Apólices que vencem nos próximos 60 dias' },
  { chave: 'Em andamento', titulo: 'Em cotação', dica: 'Levantando os valores das seguradoras' },
  { chave: 'Aguardando retorno', titulo: 'Aguardando retorno', dica: 'Proposta enviada, esperando o cliente' },
  { chave: 'Fechada', titulo: 'Fechadas', dica: 'Últimos 30 dias' },
  { chave: 'Perdida', titulo: 'Perdidas', dica: 'Últimos 30 dias' },
];

/** Nome da situação na tela ("Em andamento" é gravado, "Em cotação" é o que se lê). */
export const ROTULO_STATUS: Record<string, string> = {
  'Em andamento': 'Em cotação',
  'Aguardando retorno': 'Aguardando retorno',
  Fechada: 'Fechada',
  Perdida: 'Perdida',
};
export const CLASSE_STATUS: Record<string, string> = {
  'Em andamento': 'etiqueta--atencao',
  'Aguardando retorno': 'etiqueta--atencao',
  Fechada: 'etiqueta--ok',
  Perdida: 'etiqueta--tranquilo',
};
/** Botões do cartão, por situação. */
export const ACOES: Record<string, { para: string; rotulo: string }[]> = {
  'Em andamento': [
    { para: 'Aguardando retorno', rotulo: 'Enviada' },
    { para: 'Fechada', rotulo: 'Fechar' },
    { para: 'Perdida', rotulo: 'Perdida' },
  ],
  'Aguardando retorno': [
    { para: 'Fechada', rotulo: 'Fechar' },
    { para: 'Perdida', rotulo: 'Perdida' },
  ],
  Fechada: [{ para: 'Em andamento', rotulo: 'Reabrir' }],
  Perdida: [{ para: 'Em andamento', rotulo: 'Reabrir' }],
};

export const diasAte = (iso: string) =>
  Math.round((Date.parse(`${iso}T00:00:00`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00`)) / 86400000);

export type Arrastado = { tipo: 'cotacao'; id: number } | { tipo: 'renovar'; id: number };
