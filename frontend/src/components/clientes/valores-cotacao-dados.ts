/** Valores da cotação: tipos das respostas da API, conversão de valores digitados e cálculo de variação. */

export type Status = 'Pendente' | 'Cotada' | 'Recusada';

export interface SeguradoraApi {
  seguradoraId: number;
  nome: string;
  premio: number | null;
  premioLiquido: number | null;
  /** comissão do negócio % */
  comissao: number | null;
  /** % do co-corretor (sai da comissão do negócio) */
  cocorretor: number | null;
  agenciamento: number | null;
  parcelas: number | null;
  formaRecebimentoId: number | null;
  franquia: number | null;
  importanciaSegurada: number | null;
  status: Status;
  observacao: string;
  atual: boolean;
  /** integração com a API da seguradora (null = sem integração) — 24/11/2026 */
  api?: ApiSeguradora | null;
}

export interface OfertaApi {
  codigo: string;
  nome: string;
  premioTotal: number | null;
  premioLiquido: number | null;
  franquia: number | null;
  parcelasMax: number | null;
}

export interface ApiSeguradora {
  /** ligada, com URL e credenciais: dá para calcular */
  pronta: boolean;
  /** por que não está pronta */
  motivo: string | null;
  ultimo: {
    situacao: 'cotada' | 'recusada' | 'erro';
    mensagem: string | null;
    protocolo: string | null;
    ofertas: OfertaApi[];
    escolhida: string | null;
    dataHora: string;
  } | null;
}

export interface ResultadoCalculo {
  seguradoraId: number;
  seguradora: string;
  situacao: 'cotada' | 'recusada' | 'erro';
  mensagem: string | null;
}

export interface Produtor {
  chave: string;
  nome: string;
  percentual: number;
}

export interface Cotacao {
  id: number;
  data: string;
  status: string;
  cliente: { id: number; nome: string };
  ramo: { id: number; nome: string; dados_veiculo: boolean };
  tipo: string;
  responsavel: string;
  /** Observações da cotação (ao lado da classificação) */
  observacao: string;
  renovacao: {
    numero: string | null;
    seguradora: string;
    fimVigencia: string;
    diasParaVencer: number;
    premioLiquido: number | null;
    premioTotal: number | null;
    produtor: string | null;
    grupo: string;
    canal: string | null;
  } | null;
  veiculo: {
    placa: string | null;
    descricao: string | null;
    ano: string | null;
    fipe: number | null;
    zeroKm: boolean;
    cepPernoite: string | null;
    uso: string;
  } | null;
  /** Grupo de origem do cliente */
  grupoCliente: string;
  canal: CanalEscolhido | null;
  canalSugerido: CanalEscolhido | null;
  /** exige = o local que o canal pede (loja ou PA da Credi); locais = as opções desse local */
  opcoesCanais: { id: number; nome: string; exige: 'loja' | 'pa' | null; locais: { id: number; nome: string }[] }[];
  produtores: Produtor[];
  produtoresSugeridos: Produtor[];
  /** o perfil pode trocar os produtores; senão ficam travados (11/11/2026) */
  podeEscolherProdutor: boolean;
  opcoesProdutores: { chave: string; nome: string; detalhe: string }[];
  seguradoras: SeguradoraApi[];
  melhores: number[];
  disponiveis: { id: number; nome: string }[];
  formasRecebimento: { id: number; nome: string }[];
}

export interface Linha {
  seguradoraId: number;
  nome: string;
  atual: boolean;
  comissao: string;
  premioLiquido: string;
  premio: string;
  extra: string;
  /** parcelas do prêmio (1 = à vista) */
  parcelas: string;
  cocorretor: string;
  agenciamento: string;
  /** id em texto ('' = nenhuma) */
  formaRecebimentoId: string;
  status: Status;
  observacao: string;
}

export interface CanalEscolhido {
  canalId: number;
  /** loja (canal que pede loja) ou PA da Credi (canal que pede PA) */
  localId: number | null;
}

/** Canal na tela (ids em texto, como nos selects). */
export interface LinhaCanal {
  canalId: string;
  localId: string;
}

export const paraCanal = (c: Cotacao): LinhaCanal => {
  const k = c.canal ?? c.canalSugerido;
  return { canalId: k ? String(k.canalId) : '', localId: k?.localId ? String(k.localId) : '' };
};

export interface LinhaProdutor {
  chave: string;
  percentual: string;
}

export const decimal = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const pct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Cotação aberta: valores ainda podem mudar. "Em andamento" aparece como "Em cotação". */
export const ABERTA = (status: string) => status === 'Em andamento' || status === 'Aguardando retorno';
export const rotuloStatus = (status: string) => (status === 'Em andamento' ? 'Em cotação' : status);
export const USO: Record<string, string> = {
  particular: 'Particular',
  aplicativo: 'Aplicativo',
  comercial: 'Comercial',
};

/** "1.234,56" / "3.000" / "1234.56" / "1234" -> número; vazio -> null; inválido -> NaN */
export function lerValor(texto: string): number | null {
  const t = texto.replace(/[R$%\s]/g, '');
  if (!t) return null;
  // Com vírgula, ou só pontos de milhar ("3.000", "1.250.000"): padrão brasileiro.
  const normal = t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
  return /^\d+(\.\d{1,2})?$/.test(normal) ? Number(normal) : NaN;
}
export const valido = (v: number | null): v is number => typeof v === 'number' && !Number.isNaN(v);
export const fmt = (v: number | null, f: Intl.NumberFormat = decimal) => (v === null ? '' : f.format(v));

/** Linha da tela. A comissão é a que o produtor declara na cotação (não há comissão fixa por seguradora). */
export function paraLinha(s: SeguradoraApi, c: Cotacao): Linha {
  const forma = s.formaRecebimentoId;
  return {
    seguradoraId: s.seguradoraId,
    nome: s.nome,
    atual: s.atual,
    comissao: fmt(s.comissao, pct),
    premioLiquido: fmt(s.premioLiquido),
    premio: fmt(s.premio),
    extra: fmt(c.ramo.dados_veiculo ? s.franquia : s.importanciaSegurada),
    parcelas: s.parcelas === null ? '' : String(s.parcelas),
    cocorretor: fmt(s.cocorretor, pct),
    agenciamento: fmt(s.agenciamento, pct),
    formaRecebimentoId: forma === null ? '' : String(forma),
    status: s.status,
    observacao: s.observacao,
  };
}

export const paraLinhas = (c: Cotacao): Linha[] => c.seguradoras.map((s) => paraLinha(s, c));

/** Parcelas: vazio -> null; 1 a 48 -> número; outro -> NaN */
export function lerParcelas(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 48 ? n : NaN;
}

export const paraProdutores = (c: Cotacao): LinhaProdutor[] =>
  (c.produtores.length ? c.produtores : c.produtoresSugeridos).map((p) => ({
    chave: p.chave,
    percentual: pct.format(p.percentual),
  }));

/** Comissão da corretora %: comissão do negócio − co-corretor. */
export function comissaoCorretora(l: Linha): number | null {
  const c = lerValor(l.comissao);
  const co = lerValor(l.cocorretor);
  if (!valido(c)) return null;
  return Math.round((c - (valido(co) ? co : 0)) * 100) / 100;
}

/** Comissão da corretora em R$: prêmio líquido × (comissão − co-corretor) %. */
export function comissaoReais(l: Linha): number | null {
  const liq = lerValor(l.premioLiquido);
  const c = comissaoCorretora(l);
  return valido(liq) && c !== null ? Math.round(liq * c) / 100 : null;
}

/** As 3 melhores do que está NA TELA (antes de salvar também). */
export function ranking(linhas: Linha[]) {
  return linhas
    .map((l) => ({ ...l, valor: lerValor(l.premio) }))
    .filter((l): l is Linha & { valor: number } => l.status !== 'Recusada' && valido(l.valor))
    .sort((a, b) => a.valor - b.valor || a.nome.localeCompare(b.nome))
    .slice(0, 3);
}

/** Diferença para o prêmio atual (renovação), em %: negativo = mais barato. */
export function variacao(valor: number, atual: number | null | undefined) {
  if (!atual) return null;
  const d = ((valor - atual) / atual) * 100;
  return {
    texto: `${d > 0 ? '+' : ''}${pct.format(Math.round(d * 10) / 10)}% vs atual`,
    classe: d > 0.05 ? 'mais' : d < -0.05 ? 'menos' : 'igual',
  };
}
