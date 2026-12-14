/** De-para dos relatórios do Quiver/Teleport para os cadastros (seguradora, tipo, status, canal, ramo). */
import { chave } from '../../util/planilhas';

// ───────────────────────────── de-para (cadastros a partir dos relatórios) ─────────────────────────────

/** Seguradora: nome curto do Quiver ("Seguradora (Abreviado)") ou do Teleport → nome do cadastro. */
export const SEGURADORAS: Record<string, string> = {
  'PORTO SEGURO': 'Porto Seguro',
  'TOKIO MARINE': 'Tokio Marine',
  TOKIO: 'Tokio Marine',
  ALLIANZ: 'Allianz',
  HDI: 'HDI',
  AZUL: 'Azul',
  'AZUL COMPACTO': 'Azul',
  YELUM: 'Yelum',
  GTA: 'GTA',
  'ZURICH SEGUROS': 'Zurich',
  SUHAI: 'Suhai',
  'BRADESCO AUTO/RE': 'Bradesco Auto/RE',
  'MAPFRE SEG GERAIS': 'Mapfre',
  MAPFRE: 'Mapfre',
  'ALIRO SEGUROS': 'Aliro',
  'ALIRO M': 'Aliro',
  'BRADESCO SEGUROS': 'Bradesco Seguros',
  'EZZE SEGUROS': 'Ezze',
  MITSUI: 'Mitsui Sumitomo',
  ITAU: 'Itaú',
  INDIANA: 'Indiana',
  'C6 BANK': 'C6 Bank',
  CENTAURO: 'Centauro',
  SANTANDER: 'Santander Auto',
  SANCOR: 'Sancor',
  CHUBB: 'Chubb',
  'AMIL SEGURADORA S.A.': 'Amil',
};

export interface RamoDef {
  nome: string;
  veiculo?: boolean;
  semProducao?: boolean;
}
/** Ramo do Quiver (coluna "Ramo") → ramo do cadastro. O produto "IMOBILIÁRIA" vira o ramo Imobiliária. */
export const RAMOS: Record<string, RamoDef> = {
  'AUTOMOVEL - CASCO': { nome: 'Auto', veiculo: true },
  'AUTOMOVEL - FROTA': { nome: 'Frota' },
  CAMINHAO: { nome: 'Caminhão', veiculo: true },
  'COMPREENSIVO RESIDENCIAL': { nome: 'Residencial' },
  'COMPREENSIVO EMPRESARIAL': { nome: 'Empresarial' },
  'COMPREENSIVO CONDOMINIO': { nome: 'Condomínio' },
  VIAGEM: { nome: 'Viagem' },
  'VIDA INDIVIDUAL': { nome: 'Vida' },
  'VIDA EM GRUPO': { nome: 'Vida em grupo' },
  'ACIDENTES PESSOAIS': { nome: 'Acidentes pessoais' },
  'SEGURO DE ACIDENTES PESSOAIS DE PASSAGEIROS INDIVIDUAL': { nome: 'Acidentes pessoais' },
  'RISCOS DIVERSOS': { nome: 'Riscos diversos' },
  'TRANSPORTE NACIONAL': { nome: 'Transporte' },
  'GARANTIA SEGURADO - SETOR PRIVADO': { nome: 'Garantia' },
  'CREDITO INTERNO': { nome: 'Crédito' },
  'RC GERAL': { nome: 'Responsabilidade civil' },
  'RISCOS DE ENGENHARIA': { nome: 'Riscos de engenharia' },
  'FIANCA LOCATICIA': { nome: 'Fiança locatícia' },
  SAUDE: { nome: 'Saúde' },
  'MARITIMOS CASCO': { nome: 'Embarcação' },
  'RC PROFISSIONAL': { nome: 'RC Profissional' },
  // Consórcio fica fora da produção, como o cartão (gestora, setembro/2026)
  CONSORCIO: { nome: 'Consórcio', semProducao: true },
};
export const RAMO_IMOBILIARIA: RamoDef = { nome: 'Imobiliária' };
export const RAMO_CARTAO: RamoDef = { nome: 'Cartão', semProducao: true };

export const TIPOS = {
  novo: { nome: 'Seguro novo', descricao: 'Cliente novo para a corretora (receptivo).', exige: false },
  renovacao: { nome: 'Renovação', descricao: 'Renovação de apólice da corretora.', exige: true },
  prospeccao: { nome: 'Prospecção', descricao: 'Seguro novo buscado ativamente pela corretora.', exige: false },
} as const;
export type Tipo = keyof typeof TIPOS;

export const STATUS = {
  pendente: { nome: 'Pendente', efeito: 'pendente', descricao: 'Proposta ainda sem número de apólice.' },
  vigente: { nome: 'Vigente', efeito: 'vigente', descricao: null },
  cancelada: { nome: 'Cancelada', efeito: 'encerrada', descricao: null },
  vencida: { nome: 'Vencida', efeito: 'encerrada', descricao: null },
} as const;
export type Status = keyof typeof STATUS;

// Porto Atendimento NÃO é canal nem grupo: é PRODUTOR (usuário, 11/11/2026: "porto atendimento na
// verdade entra como produtor") — funcionário "Porto Atendimento", grupo Escritório.
export const PORTO_ATENDIMENTO = 'Porto Atendimento';
// "EMISSÃO QUIVER" = cliente que fechou direto na seguradora e ela encaminhou para a corretora
// (usuário, 11/11/2026): é PRODUTOR ("Encaminhado pela Seguradora"), grupo Escritório — não canal/grupo.
export const ENCAMINHADO = 'Encaminhado pela Seguradora';
export const CANAIS = {
  teleport: { nome: 'Teleport', descricao: 'Vendas nas lojas pelo Teleport (informar a loja).', exige: 'loja', grupo: null },
  credi: { nome: 'Credi', descricao: null, exige: 'pa', grupo: null },
  // PROVISÓRIO (usuário, 12/11/2026): Porto Atendimento volta a ser GRUPO DE PRODUÇÃO (pelo canal)
  // só para separar o número; "futuramente iremos trazer esses para o escritório" — aí sai daqui.
  porto: { nome: 'Porto Atendimento', descricao: 'Apólices emitidas pelo atendimento da Porto.', exige: null, grupo: 'Porto Atendimento' },
} as const;
export type Canal = keyof typeof CANAIS;

/** Código de concessionária no grupo de produção do Quiver → código da loja (DTWH). */
export const CONCESSIONARIAS: Record<string, string> = {
  // 'CWB.MARCA': '1.1', — preencha com as lojas da sua corretora
};

/** Apelidos do grupo de produção do Quiver ("FULANO S./...") que não batem sozinhos com o nome. */
export const APELIDOS: Record<string, string> = {
  // 'APELIDO': 'NOME COMPLETO DO FUNCIONÁRIO',
};

/** Valores das colunas de estrutura que não são pessoas. */
export const NAO_PESSOA = /AUTOMATICA|ATENDIMENTO|PROTECTA|CORRETORA|EMISSAO/;

export const titulo = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s/(-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());

/**
 * Nome do ramo do cadastro para um ramo do Quiver (coluna "Ramo"/"NomeRamo") e o produto abreviado —
 * o MESMO de-para da produção (usuário, 12/11/2026: filtro de ramo no Comparativo, também nas comissões
 * recebidas). Produto "IMOBILIÁRIA" vira Imobiliária; cartão vira Cartão; ramo sem de-para, o nome em
 * título (como a produção cria).
 */
export function ramoDoQuiver(ramo: string | undefined, produtoAbreviado?: string): string | null {
  const produto = chave(produtoAbreviado);
  if (produto === 'IMOBILIARIA') return RAMO_IMOBILIARIA.nome;
  if (produto.includes('CARTAO')) return RAMO_CARTAO.nome;
  const k = chave(ramo);
  if (!k) return null;
  return RAMOS[k]?.nome ?? titulo(ramo!);
}
