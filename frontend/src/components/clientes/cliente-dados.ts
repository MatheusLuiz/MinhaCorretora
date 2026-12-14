/** Janela do cliente: tipos das respostas da API, passos/abas, valores iniciais e máscaras de CPF/CNPJ e telefone. */
import { type NomeIcone } from '@/components/Icone';
import { type Marcacoes } from '@/components/clientes/OcorrenciasCliente';
import { soDigitos } from '@/lib/texto';

export interface Opcoes {
  gruposCliente: { id: number; nome: string; padrao: boolean }[];
  estados: { id: number; sigla: string; nome: string }[];
  /** veiculo = ramo com dados do veículo (Auto, Caminhão): a cotação pede o grupo de produção */
  ramos: { id: number; nome: string; descricao: string | null; veiculo: boolean }[];
  /** exige_apolice_anterior = Renovação (pede a apólice que está sendo renovada) */
  tiposSeguro: { id: number; nome: string; exige_apolice_anterior: boolean }[];
  /** Grupo de produção da cotação de ramo com veículo: o local que pede e de quem é o produtor */
  gruposProducao: { id: number; nome: string; exige: 'loja' | 'pa' | null; produtor: 'corretora' | 'loja'; semCotacao: boolean }[];
  lojas: { id: number; nome: string }[];
  pas: { id: number; nome: string }[];
  funcionarios: { chave: string; nome: string }[];
  produtoresLoja: { chave: string; nome: string; lojaId: number | null; loja: string | null }[];
  /** funcionário do usuário logado: o produtor (travado, salvo perfil que escolhe) — 11/11/2026 */
  meuProdutor: string | null;
  meuProdutorNome: string | null;
  escolheProdutor: boolean;
  /** ramos = ids dos ramos que a seguradora opera */
  seguradoras: { id: number; nome: string; ramos: number[] }[];
  podeCotar: boolean;
  tiposLogradouro: string[];
}

/**
 * Cotação nova (usuário, 11/11/2026): primeiro o TIPO (Seguro novo, Renovação, Prospecção), depois
 * UM ramo; ramo com veículo pede o GRUPO de produção e a loja / PA que ele pede; sempre o PRODUTOR
 * que está efetivando. Regra do grupo em backend/src/servicos/grupo-cotacao.ts.
 */
export interface NovaCotacao {
  tipoSeguroId: string;
  ramoId: string;
  grupoId: string;
  localId: string;
  produtor: string;
  seguradoras: number[];
  observacao: string;
  /** Renovação (25/11/2026): id da apólice anterior; 'fora' = não está no sistema; '' = não escolhida */
  apoliceRenovadaId: string;
}
export const cotacaoVazia = (produtor: string | null): NovaCotacao => ({
  tipoSeguroId: '',
  ramoId: '',
  grupoId: '',
  localId: '',
  produtor: produtor ?? '',
  seguradoras: [],
  observacao: '',
  apoliceRenovadaId: '',
});

export interface CotacaoExistente {
  id: number;
  data: string;
  status: string;
  ramoId: number;
  ramo: string;
  tipo: string;
  responsavel: string;
  seguradoras: string[];
}

export const PASSOS = [
  { chave: 'identificacao', rotulo: 'Identificação' },
  { chave: 'contato', rotulo: 'Contato' },
  { chave: 'endereco', rotulo: 'Endereço' },
  { chave: 'cotacao', rotulo: 'Cotação' },
] as const;
export const ULTIMO = PASSOS.length - 1;
/**
 * Ficha de cliente CADASTRADO (usuário, 11/11/2026): sem a aba Cotação; com Apólices, Atendimento
 * (as ocorrências vão para ela); Financeiro desde 25/11/2026 e o sinistro dentro do atendimento. A cotação fica no Novo cliente e na "+ Nova cotação".
 */
export const ABAS_FICHA = [
  PASSOS[0],
  PASSOS[1],
  PASSOS[2],
  { chave: 'apolices', rotulo: 'Seguros' },
  { chave: 'financeiro', rotulo: 'Financeiro' },
  { chave: 'atendimento', rotulo: 'Atendimento' },
] as const;
export const ABA_ATENDIMENTO = 5;
/**
 * Ficha do cliente em GRUPOS no topo + menu lateral com as seções de cada grupo (usuário, 25/11/2026:
 * "separações laterais pelo cadastro, financeiro e atendimento", como o sistema dos prints).
 * `passo` continua sendo o painel: 0–2 = Cadastro (Identificação, Contato, Endereço), 3 = Apólices,
 * 4 = Financeiro, 5 = Atendimento.
 */
export const GRUPOS_FICHA: { chave: string; rotulo: string; icone: NomeIcone; passos: number[] }[] = [
  { chave: 'cadastro', rotulo: 'Cadastro', icone: 'identificacao', passos: [0, 1, 2] },
  { chave: 'apolices', rotulo: 'Seguros', icone: 'apolices', passos: [3] },
  { chave: 'financeiro', rotulo: 'Financeiro', icone: 'comissoes', passos: [4] },
  { chave: 'atendimento', rotulo: 'Atendimento', icone: 'atendimento', passos: [ABA_ATENDIMENTO] },
];
export const ICONE_CADASTRO: NomeIcone[] = ['identificacao', 'telefone', 'endereco'];
export interface ItemLateral {
  chave: string;
  rotulo: string;
  icone?: NomeIcone;
  total?: number;
  alerta?: string | null;
  /** Segunda linha (ex.: seguradora · ramo da apólice) */
  sub?: string;
  /** Cor do status (bolinha): ok | atencao | critico | tranquilo */
  marca?: string;
  /** Item de voltar (fica separado dos demais) */
  voltar?: boolean;
  ativo: boolean;
  ir: () => void;
}

export interface Telefone {
  tipo: string;
  numero: string;
  whatsapp: boolean;
  principal: boolean;
}
export interface Email {
  email: string;
  principal: boolean;
}
export interface Endereco {
  cep: string;
  logradouroId: number | null;
  estadoId: string;
  municipioId: string;
  tipo: string;
  logradouro: string;
  bairro: string;
  numero: string;
  complemento: string;
}
export interface Dados {
  documento: string;
  nome: string;
  /** Grupo de ORIGEM (Escritório, Loja, Credi, Diretoria 1, Diretoria 2) — 11/11/2026 */
  grupoClienteId: string;
  /** Especial (11/11/2026): marcado uma vez, fica para sempre; exige o motivo */
  especial: boolean;
  especialMotivo: string;
  observacao: string;
  dataNascimento: string;
  sexo: string;
  estadoCivil: string;
  rg: string;
  profissao: string;
  nomeFantasia: string;
  inscricaoEstadual: string;
  responsavel: string;
  telefones: Telefone[];
  emails: Email[];
  endereco: Endereco;
  ramos: number[];
}

export interface ClienteApi extends Omit<Dados, 'grupoClienteId' | 'endereco'> {
  id: number;
  cotacoes: CotacaoExistente[];
  razaoSocialValidada: boolean;
  /** Status de cliente da pessoa (regra no banco, vw_pessoa_situacao); null = ainda não é cliente */
  situacao: { id: number; nome: string; descricao: string | null } | null;
  tipoPessoa: 'PF' | 'PJ';
  grupoClienteId: number;
  /** VIP, Diretoria, Credi (sem venda) e Especial */
  marcacoes: Marcacoes | null;
  apolices: { id: number; rotulo: string; ramoId: number; seguradora: string; fim: string; status: string }[];
  /** Pendências de importação (grupo sem cotação: Teleport, Porto Atendimento) */
  pendencias: { id: number; data: string; ramo: string; grupo: string; status: string }[];
  endereco: (Omit<Endereco, 'estadoId' | 'municipioId'> & { estadoId: number; municipioId: number; municipio: string; uf: string }) | null;
}

export interface RespostaDocumento {
  tipo: 'CPF' | 'CNPJ';
  documento: string;
  existente: { id: number; nome: string } | null;
  consulta: {
    valido: boolean;
    fonte: 'local' | 'cache' | 'api';
    encontrado?: boolean;
    situacao?: string | null;
    mensagem?: string;
    resumo?: {
      razaoSocial?: string | null;
      nomeFantasia?: string | null;
      telefone?: string | null;
      email?: string | null;
      endereco?: { cep?: string | null; numero?: string | null; complemento?: string | null };
      /** CPF (BrasilAPI): região fiscal e UFs dela */
      regiaoFiscal?: number | null;
      ufs?: string[];
    };
  } | null;
}

export interface RespostaCep {
  cep: string;
  fonte: 'base' | 'api';
  logradouro: { id: number; tipo: string; nome: string; bairro: string | null } | null;
  municipio: { id: number; nome: string };
  estado: { id: number; sigla: string; nome: string };
  sugestao?: { tipo: string; nome: string; bairro: string | null };
}

export type Situacao = { situacao: 'parado' | 'consultando' | 'ok' | 'erro' | 'aviso'; mensagem?: string };

export const ESTADOS_CIVIS = [
  ['solteiro', 'Solteiro(a)'],
  ['casado', 'Casado(a)'],
  ['uniao_estavel', 'União estável'],
  ['divorciado', 'Divorciado(a)'],
  ['separado', 'Separado(a)'],
  ['viuvo', 'Viúvo(a)'],
] as const;

export const TIPOS_TELEFONE = [
  ['celular', 'Celular'],
  ['fixo', 'Fixo'],
  ['comercial', 'Comercial'],
] as const;

export const ENDERECO_VAZIO: Endereco = {
  cep: '',
  logradouroId: null,
  estadoId: '',
  municipioId: '',
  tipo: 'Rua',
  logradouro: '',
  bairro: '',
  numero: '',
  complemento: '',
};

export function vazio(): Dados {
  return {
    documento: '',
    nome: '',
    grupoClienteId: '',
    especial: false,
    especialMotivo: '',
    observacao: '',
    dataNascimento: '',
    sexo: '',
    estadoCivil: '',
    rg: '',
    profissao: '',
    nomeFantasia: '',
    inscricaoEstadual: '',
    responsavel: '',
    telefones: [{ tipo: 'celular', numero: '', whatsapp: true, principal: true }],
    emails: [{ email: '', principal: true }],
    endereco: { ...ENDERECO_VAZIO },
    ramos: [],
  };
}

// ─────────── máscaras ───────────

export function mascaraDocumento(v: string): string {
  const s = v
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, 14);
  if (s.length <= 11 && /^\d*$/.test(s)) {
    return s
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  return s
    .replace(/^(\w{2})(\w)/, '$1.$2')
    .replace(/^(\w{2})\.(\w{3})(\w)/, '$1.$2.$3')
    .replace(/\.(\w{3})(\w)/, '.$1/$2')
    .replace(/(\w{4})(\w{1,2})$/, '$1-$2');
}

export function mascaraTelefone(v: string): string {
  const d = soDigitos(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function tipoDoDocumento(documento: string): 'PF' | 'PJ' | null {
  const s = documento.replace(/[^0-9A-Za-z]/g, '');
  return s.length === 11 ? 'PF' : s.length === 14 ? 'PJ' : null;
}
