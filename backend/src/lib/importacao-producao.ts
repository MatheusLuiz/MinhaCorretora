/**
 * Importação de um MÊS de produção a partir dos relatórios (usuário, 11/11/2026: "importar apenas
 * os dados de outubro"; cadastros criados a partir dos relatórios; Produção + Teleport + clientes).
 *
 * Usado pelo script `npm run importar:producao` (lê das pastas) e pela tela Configurações › Importação
 * (arquivos enviados: POST /api/importacao), 11/11/2026.
 *
 *   npm run importar:producao -w backend                       (outubro/2026, banco do DATABASE_URL)
 *   npm run importar:producao -w backend -- --simular          (só mostra, não grava)
 *   npm run importar:producao -w backend -- --mes 2026-11      (outro mês; pastas no padrão abaixo)
 *   npm run importar:producao -w backend -- --grupos           (refaz grupo de origem e marca Especial de quem já existe)
 *
 * Fontes (pasta RELATORIOS_DIR, padrão Documents\Seguradoras\Relatorios):
 *  - 5 - Produção\<ano>\<mm> - <Mês>\RptAnaliseProducao.CSV  (Quiver: a BASE — uma linha por documento;
 *    entram só as linhas "APÓLICE"; endossos e faturas ficam de fora)
 *  - 3 - Teleport\*.csv                                      (Teleport do mesmo mês: quem vendeu
 *    — produtor de loja ou funcionário —, carro 0 km e os dados do cliente; apólice que só existe no
 *    Teleport também entra, menos as recusadas e os endossos)
 *  - 2 - Quiver\RptClienteLista*.XLSX                        (cadastro de clientes do Quiver:
 *    nascimento, sexo, estado civil, telefones e e-mails)
 *  - 1 - Funcionarios\Funcionarios.xlsx                      (funcionários da corretora)
 *
 * Pode rodar de novo: cadastro existente (pelo nome) é reaproveitado, cliente existente (CPF/CNPJ)
 * não é alterado, apólice existente (origem + id de origem) é pulada. Regras: ver db/ESTRUTURA.md.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { prisma } from "./prisma";
import type { Prisma } from "../generated/prisma/client";
import { comUsuario } from "./auditoria";
import { chave, comCabecalho, dataBr, dataExcel, lerCsv, lerXlsx, numeroBr, type Fonte, type Linha } from "./planilhas";

/** Diretor do cliente pelo grupo de produção do Quiver (".../DIRETORIA1") ou pela estrutura ("CLIENTES DIRETORIA2"). */
function diretorDe(grupo: string, estrutura: string): "Diretoria 1" | "Diretoria 2" | null {
  const m = /[./](DIRETORIA1|DIRETORIA2)\b/.exec(grupo) ?? /CLIENTES (DIRETORIA1|DIRETORIA2)/.exec(estrutura);
  return m ? (m[1] === "DIRETORIA1" ? "Diretoria 1" : "Diretoria 2") : null;
}

/** Motivo gravado no cliente Especial que veio do Quiver (estrutura "CLIENTES ESPECIAIS" / grupo "ESPECIAIS"). */
const MOTIVO_ESPECIAL = "Importação: cliente em CLIENTES ESPECIAIS no Quiver.";

/** Campos que a importação completa numa apólice já gravada (só quando estão vazios). */
const CAMPOS_COMPLETAR = {
  id: true,
  numero: true,
  emitida_em: true,
  funcionario_id: true,
  produtor_loja_id: true,
  canal_venda_id: true,
  loja_id: true,
  pa_credi_id: true,
  veiculo_zero_km: true,
  corretor_origem: true,
  via_teleport: true,
  status_apolice_id: true,
} as const;

type ApoliceGravada = {
  id: number;
  numero: string | null;
  emitida_em: Date | null;
  funcionario_id: number | null;
  produtor_loja_id: number | null;
  canal_venda_id: number | null;
  loja_id: number | null;
  pa_credi_id: number | null;
  veiculo_zero_km: boolean | null;
  corretor_origem: string | null;
  via_teleport: boolean;
  status_apolice_id: number;
};

/**
 * O que a importação preenche numa apólice já gravada: só campo vazio (usuário, 16/11/2026: "completar só o
 * vazio"; não troca vendedor, canal ou loja que já estão lá — inclusive correção feita na tela).
 * Funcionário e produtor de loja só entram se os DOIS estiverem vazios (CHECK apolice_um_corretor_ck).
 */
function completarVazios(
  alvo: ApoliceGravada,
  a: Pick<Apolice, "funcionario" | "canal" | "lojaId" | "paId" | "zeroKm" | "numero" | "emitida" | "corretorOrigem" | "viaTeleport">,
  ids: { canal: number | null; produtor: number | null },
): Prisma.apoliceUncheckedUpdateInput {
  const d: Prisma.apoliceUncheckedUpdateInput = {};
  if (!alvo.funcionario_id && !alvo.produtor_loja_id) {
    if (a.funcionario?.id) d.funcionario_id = a.funcionario.id;
    else if (ids.produtor) d.produtor_loja_id = ids.produtor;
  }
  if (!alvo.canal_venda_id && ids.canal) d.canal_venda_id = ids.canal;
  const canalFinal = alvo.canal_venda_id ? null : a.canal; // canal só é conhecido aqui quando foi a importação que o pôs
  if (!alvo.loja_id && a.lojaId && canalFinal === "teleport") d.loja_id = a.lojaId;
  if (!alvo.pa_credi_id && a.paId && canalFinal === "credi") d.pa_credi_id = a.paId;
  if (alvo.veiculo_zero_km == null && a.zeroKm != null) d.veiculo_zero_km = a.zeroKm;
  if (!alvo.numero && a.numero) d.numero = a.numero;
  if (!alvo.emitida_em && a.emitida) d.emitida_em = data(a.emitida);
  if (!alvo.corretor_origem && a.corretorOrigem) d.corretor_origem = a.corretorOrigem;
  if (!alvo.via_teleport && a.viaTeleport) d.via_teleport = true;
  return d;
}

// Parâmetros da execução atual (uma importação por vez: ver importarProducao)
let simular = false;
let refazerGrupos = false;
let MES = "2026-10";
let HOJE = new Date().toISOString().slice(0, 10);
let saida: string[] = [];
let eco = false;
let progredir: ((p: ProgressoImportacao) => void) | undefined;
/** Avisa a tela em que etapa a importação está (16/11/2026). */
function etapa(nome: string, feito?: number, total?: number) {
  progredir?.({ etapa: nome, feito, total });
}
/** Registra uma linha do relatório da importação (e mostra no console quando é o script). */
function log(...partes: unknown[]) {
  const s = partes.map((x) => (typeof x === "string" ? x : JSON.stringify(x, null, 2))).join(" ");
  saida.push(s);
  if (eco) console.log(s);
}
export const NOMES_MES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIR = process.env.RELATORIOS_DIR ?? join(homedir(), "Documents", "Seguradoras", "Relatorios");

// ───────────────────────────── de-para (cadastros a partir dos relatórios) ─────────────────────────────

/** Seguradora: nome curto do Quiver ("Seguradora (Abreviado)") ou do Teleport → nome do cadastro. */
const SEGURADORAS: Record<string, string> = {
  "PORTO SEGURO": "Porto Seguro",
  "TOKIO MARINE": "Tokio Marine",
  TOKIO: "Tokio Marine",
  ALLIANZ: "Allianz",
  HDI: "HDI",
  AZUL: "Azul",
  "AZUL COMPACTO": "Azul",
  YELUM: "Yelum",
  GTA: "GTA",
  "ZURICH SEGUROS": "Zurich",
  SUHAI: "Suhai",
  "BRADESCO AUTO/RE": "Bradesco Auto/RE",
  "MAPFRE SEG GERAIS": "Mapfre",
  MAPFRE: "Mapfre",
  "ALIRO SEGUROS": "Aliro",
  "ALIRO M": "Aliro",
  "BRADESCO SEGUROS": "Bradesco Seguros",
  "EZZE SEGUROS": "Ezze",
  MITSUI: "Mitsui Sumitomo",
  ITAU: "Itaú",
  INDIANA: "Indiana",
  "C6 BANK": "C6 Bank",
  CENTAURO: "Centauro",
  SANTANDER: "Santander Auto",
  SANCOR: "Sancor",
  CHUBB: "Chubb",
  "AMIL SEGURADORA S.A.": "Amil",
};

interface RamoDef {
  nome: string;
  veiculo?: boolean;
  semProducao?: boolean;
}
/** Ramo do Quiver (coluna "Ramo") → ramo do cadastro. O produto "IMOBILIÁRIA" vira o ramo Imobiliária. */
const RAMOS: Record<string, RamoDef> = {
  "AUTOMOVEL - CASCO": { nome: "Auto", veiculo: true },
  "AUTOMOVEL - FROTA": { nome: "Frota" },
  CAMINHAO: { nome: "Caminhão", veiculo: true },
  "COMPREENSIVO RESIDENCIAL": { nome: "Residencial" },
  "COMPREENSIVO EMPRESARIAL": { nome: "Empresarial" },
  "COMPREENSIVO CONDOMINIO": { nome: "Condomínio" },
  VIAGEM: { nome: "Viagem" },
  "VIDA INDIVIDUAL": { nome: "Vida" },
  "VIDA EM GRUPO": { nome: "Vida em grupo" },
  "ACIDENTES PESSOAIS": { nome: "Acidentes pessoais" },
  "SEGURO DE ACIDENTES PESSOAIS DE PASSAGEIROS INDIVIDUAL": { nome: "Acidentes pessoais" },
  "RISCOS DIVERSOS": { nome: "Riscos diversos" },
  "TRANSPORTE NACIONAL": { nome: "Transporte" },
  "GARANTIA SEGURADO - SETOR PRIVADO": { nome: "Garantia" },
  "CREDITO INTERNO": { nome: "Crédito" },
  "RC GERAL": { nome: "Responsabilidade civil" },
  "RISCOS DE ENGENHARIA": { nome: "Riscos de engenharia" },
  "FIANCA LOCATICIA": { nome: "Fiança locatícia" },
  SAUDE: { nome: "Saúde" },
  "MARITIMOS CASCO": { nome: "Embarcação" },
  "RC PROFISSIONAL": { nome: "RC Profissional" },
  // Consórcio fica fora da produção, como o cartão (gestora, setembro/2026)
  CONSORCIO: { nome: "Consórcio", semProducao: true },
};
const RAMO_IMOBILIARIA: RamoDef = { nome: "Imobiliária" };
const RAMO_CARTAO: RamoDef = { nome: "Cartão", semProducao: true };

const TIPOS = {
  novo: { nome: "Seguro novo", descricao: "Cliente novo para a corretora (receptivo).", exige: false },
  renovacao: { nome: "Renovação", descricao: "Renovação de apólice da corretora.", exige: true },
  prospeccao: { nome: "Prospecção", descricao: "Seguro novo buscado ativamente pela corretora.", exige: false },
} as const;
type Tipo = keyof typeof TIPOS;

const STATUS = {
  pendente: { nome: "Pendente", efeito: "pendente", descricao: "Proposta ainda sem número de apólice." },
  vigente: { nome: "Vigente", efeito: "vigente", descricao: null },
  cancelada: { nome: "Cancelada", efeito: "encerrada", descricao: null },
  vencida: { nome: "Vencida", efeito: "encerrada", descricao: null },
} as const;
type Status = keyof typeof STATUS;

// Porto Atendimento NÃO é canal nem grupo: é PRODUTOR (usuário, 11/11/2026: "porto atendimento na
// verdade entra como produtor") — funcionário "Porto Atendimento", grupo Escritório.
const PORTO_ATENDIMENTO = "Porto Atendimento";
// "EMISSÃO QUIVER" = cliente que fechou direto na seguradora e ela encaminhou para a corretora
// (usuário, 11/11/2026): é PRODUTOR ("Encaminhado pela Seguradora"), grupo Escritório — não canal/grupo.
const ENCAMINHADO = "Encaminhado pela Seguradora";
const CANAIS = {
  teleport: { nome: "Teleport", descricao: "Vendas nas lojas pelo Teleport (informar a loja).", exige: "loja", grupo: null },
  credi: { nome: "Credi", descricao: null, exige: "pa", grupo: null },
  // PROVISÓRIO (usuário, 12/11/2026): Porto Atendimento volta a ser GRUPO DE PRODUÇÃO (pelo canal)
  // só para separar o número; "futuramente iremos trazer esses para o escritório" — aí sai daqui.
  porto: { nome: "Porto Atendimento", descricao: "Apólices emitidas pelo atendimento da Porto.", exige: null, grupo: "Porto Atendimento" },
} as const;
type Canal = keyof typeof CANAIS;

/** Código de concessionária no grupo de produção do Quiver → código da loja (DTWH). */
const CONCESSIONARIAS: Record<string, string> = {
  "CAC.BYD": "25.6",
  "CWB.BYD.MARIO": "25.3",
  "CWB.BYD.PORTAO": "25.8",
  "CWB.BYD.ROCK": "25.1",
  "LDB.BYD": "25.7",
  "MGA.BYD": "25.2",
  "PGZ.BYD": "25.5",
  "CWB.GAC": "400.40",
  "CWB.HARLEY": "100.1",
  "CWB.VOLVO": "300.30",
  "CWB.VW.PINH": "1.2",
  "MGA.VW": "1.9",
  "MGA.HONDA": "10.3",
  "SJP.HONDA": "10.2",
  "CWB.AUDI": "5.3", // confirmado pelo usuário (11/11/2026)
  "POA.LYON": "20.3", // confirmado pelo usuário (11/11/2026)
};

/** Apelidos do grupo de produção do Quiver ("FULANO SILVA/...") que não batem sozinhos com o nome. */
const APELIDOS: Record<string, string> = {
  // "FULANO SI.": "FULANO DA SILVA SAURO",
};

/** Valores das colunas de estrutura que não são pessoas. */
const NAO_PESSOA = /AUTOMATICA|ATENDIMENTO|PROTECTA|CORRETORA|EMISSAO/;

// ───────────────────────────── utilidades ─────────────────────────────

const titulo = (s: string) =>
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
  if (produto === "IMOBILIARIA") return RAMO_IMOBILIARIA.nome;
  if (produto.includes("CARTAO")) return RAMO_CARTAO.nome;
  const k = chave(ramo);
  if (!k) return null;
  return RAMOS[k]?.nome ?? titulo(ramo!);
}

function documento(bruto: string, tipo: "PF" | "PJ"): string {
  let d = bruto.replace(/\D/g, "");
  if (tipo === "PJ" && d.length === 15 && d.startsWith("0")) d = d.slice(1); // Quiver: 3 dígitos na raiz
  return d.padStart(tipo === "PF" ? 11 : 14, "0");
}

function telefone(bruto: string): string | null {
  let d = (bruto ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (!/^[1-9][0-9][0-9]{8,9}$/.test(d)) return null;
  if (d.length === 11 && d[2] !== "9") return null;
  if (/^(\d)\1+$/.test(d.slice(2))) return null;
  return d;
}
const tipoTelefone = (n: string, comercial: boolean) => (comercial ? "comercial" : n.length === 11 || /[6-9]/.test(n[2]!) ? "celular" : "fixo");

const emailValido = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

function estadoCivil(s: string): string | null {
  const k = chave(s);
  if (!k) return null;
  if (k === "C" || k.startsWith("CASAD")) return "casado";
  if (k === "S" || k.startsWith("SOLTEIR")) return "solteiro";
  if (k === "V" || k.startsWith("VIUV")) return "viuvo";
  if (k === "D" || k.startsWith("DIVORCI")) return "divorciado";
  if (k.startsWith("SEPARAD") || k === "J") return "separado";
  if (k.startsWith("UNIAO") || k.startsWith("CONVIV") || k === "U" || k === "M") return "uniao_estavel";
  return null;
}
function nascimentoValido(d: string | null): string | null {
  return d && d >= "1900-01-01" && d <= HOJE ? d : null;
}
const maisUmDia = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);
const data = (d: string) => new Date(`${d}T00:00:00Z`);

// ───────────────────────────── pessoas da corretora ─────────────────────────────

interface Func {
  nome: string;
  chave: string;
  email: string | null;
  cargo: string | null;
  nascimento: string | null;
  planilha: boolean;
  id?: number;
}

/** O candidato ("FULANO SILVA", "Fulano da Silva", "FULANO SI.") é esta pessoa? */
function bate(candidato: string, nome: string): boolean {
  const c = candidato.split(" ").map((t) => t.replace(/\.$/, "")).filter((t) => t && !["DE", "DA", "DO", "DAS", "DOS", "E"].includes(t));
  const n = nome.split(" ");
  if (!c.length || c[0] !== n[0]) return false;
  if (c.every((t) => n.some((x) => x.startsWith(t)))) return true;
  return c.length >= 3 && c[c.length - 1] === n[n.length - 1]; // primeiro + último iguais (grafias diferentes no meio)
}
function acharFuncionario(funcs: Func[], texto: string): Func | null {
  let k = chave(texto).replace(/\s*-\s*\d+$/, "").trim();
  if (!k || NAO_PESSOA.test(k)) return null;
  k = APELIDOS[k] ?? k;
  const exato = funcs.find((f) => f.chave === k);
  if (exato) return exato;
  const achados = funcs.filter((f) => bate(k, f.chave));
  return achados.length === 1 ? achados[0]! : null;
}

// ───────────────────────────── leitura das fontes ─────────────────────────────

/** Fontes do mês nas pastas de RELATORIOS_DIR (script). */
export function caminhosDoMes(mes: string): Fontes {
  MES = mes;
  return caminhos();
}
/** Cadastro de clientes do Quiver e planilha de funcionários: sempre das pastas (a tela só envia Quiver e Teleport). */
export function fontesFixas(): Pick<Fontes, "clientes" | "funcionarios"> {
  const pastaCli = join(DIR, "2 - Quiver");
  return {
    clientes: existsSync(pastaCli) ? readdirSync(pastaCli).filter((f) => /^RptClienteLista.*\.xlsx$/i.test(f)).map((f) => join(pastaCli, f)) : [],
    funcionarios: join(DIR, "1 - Funcionarios", "Funcionarios.xlsx"),
  };
}

function caminhos(): Fontes {
  const [ano, mm] = MES.split("-");
  const pastaMes = `${Number(mm)} - ${NOMES_MES[Number(mm) - 1]}`;
  // Relatório de produção do Quiver: "5 - Produção\<ano>\<mm - Mês>" ou "2 - Quiver\<ano>\<mm - Mês>" (11/11/2026)
  const quiver =
    [join(DIR, "5 - Produção", ano!, pastaMes, "RptAnaliseProducao.CSV"), join(DIR, "2 - Quiver", ano!, pastaMes, "RptAnaliseProducao.CSV")].find((f) => existsSync(f)) ??
    join(DIR, "5 - Produção", ano!, pastaMes, "RptAnaliseProducao.CSV");
  // Teleport: "3 - Teleport\<ano>\<mm - Mês>\*.csv" (11/11/2026) e, por compatibilidade, "3 - Teleport\*.csv"
  const csvs = (p: string) => (existsSync(p) ? readdirSync(p).filter((f) => /\.csv$/i.test(f)).map((f) => join(p, f)) : []);
  const teleport = [...csvs(join(DIR, "3 - Teleport", ano!, pastaMes)), ...csvs(join(DIR, "3 - Teleport"))];
  const pastaCli = join(DIR, "2 - Quiver");
  const clientes = existsSync(pastaCli) ? readdirSync(pastaCli).filter((f) => /^RptClienteLista.*\.xlsx$/i.test(f)).map((f) => join(pastaCli, f)) : [];
  const funcionarios = join(DIR, "1 - Funcionarios", "Funcionarios.xlsx");
  if (!existsSync(quiver)) throw new Error(`Relatório de produção não encontrado: ${quiver}`);
  return { quiver, teleport, clientes, funcionarios };
}

interface Cliente {
  doc: string;
  tipo: "PF" | "PJ";
  nome: string;
  nascimento: string | null;
  sexo: "M" | "F" | null;
  estadoCivil: string | null;
  rg: string | null;
  profissao: string | null;
  emails: string[];
  telefones: { numero: string; comercial: boolean; principal: boolean }[];
  origem?: { tipo: "teleport" | "credi" | "escritorio"; lojaId: number | null; paId: number | null };
  /** grupo de origem (Escritório, Loja, Credi, Diretoria 1, Diretoria 2, VIP) e se é Especial ("ESPECIAIS" no Quiver) */
  grupo?: string;
  especial?: boolean;
}

interface Apolice {
  origem: "quiver_relatorio" | "teleport";
  idOrigem: bigint;
  doc: string;
  seguradora: string;
  ramo: RamoDef;
  tipo: Tipo;
  status: Status;
  numero: string | null;
  inicio: string;
  fim: string;
  emitida: string | null;
  premioLiquido: number | null;
  premioTotal: number | null;
  /** Comissão da corretora (Quiver: coluna "Comissão"; só Teleport: sem). */
  comissao: number | null;
  /** Comissão como veio do Quiver, só quando foi corrigida (vírgula fora do lugar). */
  comissaoQuiver: number | null;
  comissaoCorrecao: string | null;
  canal: Canal | null;
  lojaCodigo: string | null; // loja por código de concessionária (Quiver)
  lojaId: number | null;
  paId: number | null;
  viaTeleport: boolean;
  funcionario: Func | null;
  produtorLoja: string | null; // chave do produtor de loja (Teleport)
  zeroKm: boolean | null;
  corretorOrigem: string | null;
  grupoOrigem: string | null;
  vip: boolean;
  /** diretor do cliente (grupo de origem Diretoria 1 / Diretoria 2) */
  diretoria: "Diretoria 1" | "Diretoria 2" | null;
  especial: boolean;
  /** Apólice do Quiver casada com uma linha do Teleport: o certificado (para unificar com a "só Teleport" já gravada). */
  certTeleport: bigint | null;
  /** 1ª parcela (Quiver): vira a pendência do 1º pagamento do financeiro (16/11/2026). */
  primeiraParcela: { vencimento: string | null; forma: string | null; parcelas: number | null } | null;
}

/** Pendências que a importação cria: só de apólices recentes (reimportar um mês antigo não enche os quadros). */
const DIAS_PENDENCIA = 60;

export interface Fontes {
  /** null: importação só do Teleport, sem Quiver do mês guardado (16/11/2026). */
  quiver: Fonte | null;
  teleport: Fonte[];
  clientes: Fonte[];
  funcionarios: Fonte;
}

export interface OpcoesImportacao {
  mes: string;
  fontes: Fontes;
  simular?: boolean;
  refazerGrupos?: boolean;
  /** Usuário da auditoria; sem ele: IMPORTAR_EMAIL ou o 1º Administrador. */
  usuarioId?: string;
  /** Mostra o relatório no console (script). */
  eco?: boolean;
  /** Chamado a cada etapa (e a cada lote gravado), para a tela mostrar o andamento. */
  aoProgredir?: (p: ProgressoImportacao) => void;
}

export interface ProgressoImportacao {
  etapa: string;
  feito?: number;
  total?: number;
}

export interface ResultadoImportacao {
  mes: string;
  simulacao: boolean;
  numeros: { apolices: number; quiver: number; soTeleport: number; teleportCasadas: number; teleport: number; clientes: number; rejeitados: number; canceladas: number; pendentes: number };
  gravado: Record<string, number> | null;
  relatorio: string[];
}

let ocupado = false;

/**
 * Importa um MÊS de produção (Quiver + Teleport). Uma por vez (estado do módulo).
 * Na simulação nada é gravado; o relatório (texto) vem em `relatorio`.
 */
export async function importarProducao(op: OpcoesImportacao): Promise<ResultadoImportacao> {
  if (ocupado) throw new Error("Já há uma importação em andamento. Aguarde terminar.");
  ocupado = true;
  try {
    MES = op.mes;
    simular = !!op.simular;
    refazerGrupos = !!op.refazerGrupos;
    HOJE = new Date().toISOString().slice(0, 10);
    saida = [];
    eco = !!op.eco;
    progredir = op.aoProgredir;
    return await executar(op);
  } finally {
    ocupado = false;
    progredir = undefined;
  }
}

async function executar(op: OpcoesImportacao): Promise<ResultadoImportacao> {
  const fontes = op.fontes;
  log(`Mês ${MES}${simular ? " (SIMULAÇÃO)" : ""}`);
  log(`  produção: ${!fontes.quiver ? "(sem relatório do Quiver)" : typeof fontes.quiver === "string" ? fontes.quiver : "arquivo enviado"}`);
  log(`  teleport: ${fontes.teleport.length} arquivo(s); clientes: ${fontes.clientes.length} arquivo(s)`);

  // ── funcionários da corretora (planilha) ──
  etapa("Lendo a planilha de funcionários");
  const funcs: Func[] = [];
  if (typeof fontes.funcionarios !== "string" || existsSync(fontes.funcionarios)) {
    const emails = new Set<string>();
    for (const l of lerXlsx(fontes.funcionarios).slice(1)) {
      const nome = (l[0] ?? "").trim();
      if (!nome) continue;
      let email = (l[3] ?? "").trim().toLowerCase() || null;
      if (email && (emails.has(email) || !emailValido(email))) email = null; // e-mail compartilhado (endosso@): fica no 1º
      if (email) emails.add(email);
      funcs.push({ nome: titulo(nome), chave: chave(nome), email, cargo: (l[4] ?? "").trim() || null, nascimento: nascimentoValido(dataExcel(l[1] ?? "")), planilha: true });
    }
  }

  // ── Quiver: relatório de produção ──
  etapa("Lendo o relatório do Quiver");
  const linhasQ = (fontes.quiver ? comCabecalho(lerCsv(fontes.quiver), "Código do Documento") : []).filter((r) => r["Tipo documento"] === "APÓLICE" && r["Início de Vigência"]?.slice(3) === `${MES.slice(5)}/${MES.slice(0, 4)}`);
  const COLS_ESTRUTURA = ["BRF NOVOS E RENOVAÇÃO", "NOVOS PROTECTA", "PROSPECÇÃO", "RENOVAÇÕES PROTECTA", "DISTRIBUIÇÃO DE RENOVAÇÃO", "RAMOS ELEMENTARES"];

  // ex-funcionários / quem não está na planilha: nomes completos das colunas de estrutura
  for (const r of linhasQ)
    for (const col of COLS_ESTRUTURA) {
      const v = r[col];
      if (!v) continue;
      const k = chave(v).replace(/\s*-\s*\d+$/, "");
      if (NAO_PESSOA.test(k) || acharFuncionario(funcs, k)) continue;
      funcs.push({ nome: titulo(k), chave: k, email: null, cargo: null, nascimento: null, planilha: false });
    }
  // produtor "Porto Atendimento" (não é pessoa: NAO_PESSOA não o acha pelo nome; entra pela regra do grupo)
  funcs.push({ nome: PORTO_ATENDIMENTO, chave: "PORTO ATENDIMENTO", email: null, cargo: "Produtor", nascimento: null, planilha: true });
  funcs.push({ nome: ENCAMINHADO, chave: "ENCAMINHADO PELA SEGURADORA", email: null, cargo: "Produtor", nascimento: null, planilha: true });
  for (const k of Object.values(APELIDOS))
    if (!funcs.some((f) => f.chave === k)) funcs.push({ nome: titulo(k), chave: k, email: null, cargo: null, nascimento: null, planilha: false });

  // ── Teleport ──
  etapa("Lendo o relatório do Teleport");
  const linhasT: Linha[] = fontes.teleport.flatMap((f) => comCabecalho(lerCsv(f), "Certificado TELEPORT")).filter((r) => r["Certificado TELEPORT"] && dataBr(r["Início de Vigência"])?.slice(0, 7) === MES);

  // ── cadastros do banco ──
  const lojas = await prisma.loja.findMany({ select: { id: true, codigo: true, nome: true } });
  const lojaPorCodigo = new Map(lojas.map((l) => [l.codigo, l.id]));
  const funcLoja = await prisma.funcionario_loja.findMany({ select: { nome: true, cpf: true, loja_id: true } });
  const funcLojaPorNome = new Map<string, { cpf: string | null; loja_id: number | null } | null>();
  for (const f of funcLoja) {
    const k = chave(f.nome);
    funcLojaPorNome.set(k, funcLojaPorNome.has(k) ? null : f); // homônimo: não usa
  }
  const pas = await prisma.pa_credi.findMany({ select: { id: true, nome: true, descricao: true } });
  const paPorTexto = new Map<string, number>();
  for (const p of pas) {
    paPorTexto.set(chave(p.nome), p.id);
    paPorTexto.set(chave(p.nome).replace(" - DIRETORIA", " DIRETORIA"), p.id);
    const q = p.descricao?.match(/CREDI\/([^(]+)/);
    if (q) paPorTexto.set(chave(q[1]), p.id);
  }

  // produtores de loja (Teleport): quem vendeu e não é funcionário da corretora
  const produtores = new Map<string, { nome: string; cpf: string | null; lojaId: number | null }>();
  const lojaDoVendedor = (nome: string) => funcLojaPorNome.get(chave(nome))?.loja_id ?? null;
  for (const r of linhasT) {
    const p = r["Produtor"] ?? "";
    if (!p || acharFuncionario(funcs, p)) continue;
    const k = chave(p);
    if (produtores.has(k)) continue;
    const fl = funcLojaPorNome.get(k);
    produtores.set(k, { nome: titulo(p), cpf: fl?.cpf ?? null, lojaId: fl?.loja_id ?? null });
  }

  // ── apólices do Quiver ──
  etapa("Montando as apólices e os clientes");
  const teleportUsadas = new Set<string>();
  const docT = (r: Linha) => documento(r["CPF/CNPJ"] ?? "", (r["CPF/CNPJ"] ?? "").replace(/\D/g, "").length > 11 ? "PJ" : "PF");
  const teleportPorCliente = new Map<string, Linha[]>();
  for (const r of linhasT) {
    if (r["Situação"] === "Recusada" || r["Endosso"] !== "0") continue;
    const k = `${docT(r)}|${dataBr(r["Início de Vigência"])}`;
    teleportPorCliente.set(k, [...(teleportPorCliente.get(k) ?? []), r]);
  }
  const avisos: string[] = [];
  const apolices: Apolice[] = [];
  const clientes = new Map<string, Cliente>();
  const novoCliente = (doc: string, tipo: "PF" | "PJ", nome: string): Cliente => {
    let c = clientes.get(doc);
    if (!c) {
      c = { doc, tipo, nome: nome.trim(), nascimento: null, sexo: null, estadoCivil: null, rg: null, profissao: null, emails: [], telefones: [] };
      clientes.set(doc, c);
    }
    return c;
  };
  const addEmail = (c: Cliente, e: string | undefined) => {
    for (const x of (e ?? "").split(/[;,\s]+/)) {
      const v = x.trim().toLowerCase();
      if (v && emailValido(v) && !c.emails.includes(v)) c.emails.push(v);
    }
  };
  const addTel = (c: Cliente, bruto: string | undefined, comercial = false, principal = false) => {
    const n = telefone(bruto ?? "");
    if (!n) return;
    const t = c.telefones.find((x) => x.numero === n);
    if (t) t.principal ||= principal;
    else c.telefones.push({ numero: n, comercial, principal });
  };

  for (const r of linhasQ) {
    const tipoP = r["Tipo pessoa"] === "Jurídica" ? "PJ" : "PF";
    const doc = documento(r["CPF/CNPJ"] ?? "", tipoP);
    const c = novoCliente(doc, tipoP, r["Cliente"] ?? "");
    addEmail(c, r["E_mail"]);

    const g = chave(r["Grupo de produção"]);
    const estrutura = chave(r["ESTRUTURA DE VENDAS"]);
    const inicio = dataBr(r["Início de Vigência"])!;
    let fim = dataBr(r["Término de Vigência"]) ?? inicio;
    if (fim <= inicio) {
      avisos.push(`fim de vigência corrigido (início + 1 dia): doc ${r["Código do Documento"]}`);
      fim = maisUmDia(inicio);
    }
    let numero = (r["Apólice"] ?? "").trim() || null;

    // Teleport da mesma apólice: mesmo cliente + início; número igual ou um terminando com o outro
    const candidatos = (teleportPorCliente.get(`${doc}|${inicio}`) ?? []).filter((t) => !teleportUsadas.has(t["Certificado TELEPORT"]!));
    const tel =
      candidatos.find((t) => {
        const n = (t["Núm. da Apólice"] ?? "").replace(/\D/g, "");
        const m = (numero ?? "").replace(/\D/g, "");
        return n && m && (n === m || n.endsWith(m) || m.endsWith(n));
      }) ?? (candidatos.length === 1 && (!numero || !candidatos[0]!["Núm. da Apólice"]) ? candidatos[0] : undefined);
    if (tel) teleportUsadas.add(tel["Certificado TELEPORT"]!);
    // proposta sem número no Quiver que o Teleport já mostra emitida: usa o número do Teleport
    if (tel && !numero && tel["Situação"] === "Emitida") numero = (tel["Núm. da Apólice"] ?? "").trim() || null;

    // tipo de seguro
    let tipo: Tipo = r["Tipo de Negócio"] === "R" ? "renovacao" : "novo";
    if (/\bPROS\b|PROS\./.test(g)) tipo = "prospeccao";
    // Grupo "PORTO ATENDIMENTO" e os "…/REN.PORTO ATENDIMENTO[/TELEPORT]" são SEMPRE renovação,
    // nunca seguro novo (usuário, 11/11/2026), mesmo que o Quiver traga "Tipo de Negócio" = N.
    // O grupo de produção não muda: os "/TELEPORT" seguem em Teleport - Escritório.
    if (g === "PORTO ATENDIMENTO" || g.includes("REN.PORTO ATENDIMENTO")) tipo = "renovacao";

    // canal
    let canal: Canal | null = null;
    let paId: number | null = null;
    if (g.includes("CREDI") || estrutura.includes("PORTO CREDI")) {
      canal = "credi";
      const m = g.match(/CREDI\/(.+?)(\/TELEPORT)?$/);
      paId = (m && paPorTexto.get(m[1]!.trim())) || paPorTexto.get(chave(r["SUB-PRODUTOR"])) || null;
    } else if (g === "TELEPORT/LOJA") canal = "teleport";
    // renovação / seguro novo / prospecção é o TIPO, não canal (usuário, 11/11/2026): sem canal = Escritório

    // concessionária no grupo (PROS.CWB.BYD.PORTAO.N): loja de origem e carro novo/usado
    let lojaCodigo: string | null = null;
    let zeroKm: boolean | null = null;
    const conc = g.match(/(?:^|[./])((?:CWB|CAC|LDB|MGA|PGZ|POA|SJP)\.[A-Z.]+?)\.(N|U)(?:\/|$)/);
    if (conc) {
      lojaCodigo = CONCESSIONARIAS[conc[1]!] ?? null;
      zeroKm = conc[2] === "N";
      if (!lojaCodigo) avisos.push(`concessionária sem loja: ${conc[1]}`);
    }

    // fechamento: colunas de estrutura do Quiver; senão o prefixo do grupo ("FULANO SILVA/...")
    let funcionario: Func | null = null;
    let corretorOrigem: string | null = null;
    for (const col of COLS_ESTRUTURA) {
      const v = r[col];
      if (!v) continue;
      corretorOrigem ??= v;
      funcionario ??= acharFuncionario(funcs, v);
    }
    if (!funcionario) {
      const prefixo = (r["Grupo de produção"] ?? "").split(/\/|\\| - /)[0]!.trim();
      if (prefixo && g !== "TELEPORT/LOJA") {
        corretorOrigem ??= prefixo;
        funcionario = acharFuncionario(funcs, prefixo);
      }
    }

    // Porto Atendimento é o produtor quando não há funcionário da corretora na estrutura/grupo
    if (!funcionario && (g.includes("PORTO ATENDIMENTO") || estrutura.includes("PORTO ATENDIMENTO"))) {
      funcionario = funcs.find((f) => f.nome === PORTO_ATENDIMENTO)!;
      corretorOrigem ??= "PORTO ATENDIMENTO";
    }

    // EMISSÃO QUIVER sem funcionário: produtor "Encaminhado pela Seguradora"
    if (!funcionario && !canal && (g.startsWith("EMISSAO QUIVER") || estrutura.includes("EMISSAO QUIVER"))) {
      funcionario = funcs.find((f) => f.nome === ENCAMINHADO)!;
      corretorOrigem ??= "EMISSÃO QUIVER";
    }

    let produtorLoja: string | null = null;
    let viaTeleport = g.endsWith("/TELEPORT") || g === "TELEPORT/LOJA" || !!tel;
    if (tel) {
      // o Teleport diz quem vendeu: funcionário da corretora ou produtor de loja
      const p = tel["Produtor"] ?? "";
      const f = acharFuncionario(funcs, p);
      if (f) {
        funcionario = f;
        if (canal === "teleport") canal = null;
      } else if (p) {
        produtorLoja = chave(p);
        funcionario = null;
        if (canal !== "credi") canal = "teleport";
      }
      corretorOrigem = p || corretorOrigem;
      zeroKm = tel["Zero KM"] === "Sim" ? true : tel["Zero KM"] === "Não" ? false : zeroKm;
      viaTeleport = true;
    } else if (canal === "teleport") {
      avisos.push(`TELEPORT/LOJA sem a linha do Teleport (sem vendedor): doc ${r["Código do Documento"]} ${r["Cliente"]}`);
    }

    // PROVISÓRIO (usuário, 12/11/2026): grupo "PORTO ATENDIMENTO" (só ele) vai para o grupo de produção
    // Porto Atendimento pelo canal; o que passou pelo Teleport segue em Teleport - Escritório / Loja.
    if (g === "PORTO ATENDIMENTO" && !canal && !viaTeleport && !produtorLoja) canal = "porto";

    // status
    let status: Status = "vigente";
    if (r["Situação"] === "Cancelada") status = "cancelada";
    else if (!numero) status = "pendente";
    else if (fim < HOJE) status = "vencida";

    // ramo
    const produto = chave(r["Nome Abreviado do Produto"]);
    let ramo: RamoDef = RAMOS[chave(r["Ramo"])] ?? { nome: titulo(r["Ramo"] || "Outros") };
    if (produto === "IMOBILIARIA") ramo = RAMO_IMOBILIARIA;
    else if (produto.includes("CARTAO")) ramo = RAMO_CARTAO;
    if (!RAMOS[chave(r["Ramo"])]) avisos.push(`ramo sem de-para: ${r["Ramo"]}`);

    const seg = SEGURADORAS[chave(r["Seguradora (Abreviado)"])] ?? titulo(r["Seguradora (Abreviado)"] || r["Seguradora"] || "");
    if (!SEGURADORAS[chave(r["Seguradora (Abreviado)"])]) avisos.push(`seguradora sem de-para: ${r["Seguradora (Abreviado)"]}`);

    apolices.push({
      origem: "quiver_relatorio",
      idOrigem: BigInt(r["Código do Documento"]!),
      doc,
      seguradora: seg,
      ramo,
      tipo,
      status,
      numero,
      inicio,
      fim,
      emitida: dataBr(r["Data Emissão"]) ?? (tel ? dataBr(tel["Data de Emissão"]) : null),
      premioLiquido: numeroBr(r["Prêmio líq. do seguro"] || r["Prêmio"]),
      premioTotal: numeroBr(r["PremioTotal"]),
      // A comissão do Quiver NÃO entra mais (usuário, 24/11/2026: "dentro do quiver não podemos confiar nos
      // números de comissões... zere os dados de comissões importados do quiver"): a comissão da apólice vem
      // do % do extrato da seguradora (lib/importacao-comissao.ts).
      comissao: null,
      comissaoQuiver: null,
      comissaoCorrecao: null,
      canal,
      lojaCodigo,
      lojaId: null,
      paId,
      viaTeleport,
      funcionario,
      produtorLoja,
      zeroKm,
      corretorOrigem,
      grupoOrigem: r["Grupo de produção"] || null,
      vip: /\bVIP\b/.test(g) || estrutura.includes("CLIENTE VIP"),
      diretoria: diretorDe(g, estrutura),
      especial: g.includes("ESPECIAIS") || estrutura.includes("CLIENTES ESPECIAIS"),
      certTeleport: tel ? BigInt(tel["Certificado TELEPORT"]!) : null,
      primeiraParcela: {
        vencimento: dataBr(r["Data vencimento 1ª parcela"]),
        forma: (r["Forma de pagto 1ª parc"] ?? "").trim().slice(0, 40) || null,
        parcelas: /^\d+$/.test((r["Quantidade de Parcelas"] ?? "").trim()) ? Math.min(Number(r["Quantidade de Parcelas"]), 999) : null,
      },
    });
  }

  // ── apólices que só estão no Teleport ──
  let soTeleport = 0;
  for (const lista of teleportPorCliente.values())
    for (const t of lista) {
      if (teleportUsadas.has(t["Certificado TELEPORT"]!)) continue;
      const doc = docT(t);
      const tipoP = doc.length > 11 ? "PJ" : "PF";
      novoCliente(doc, tipoP, t["Nome Civil do Segurado"] || t["Nome Social do Segurado"] || "");
      const inicio = dataBr(t["Início de Vigência"])!;
      let fim = dataBr(t["Fim de Vigência"]) ?? inicio;
      if (fim <= inicio) fim = maisUmDia(inicio);
      const p = t["Produtor"] ?? "";
      const f = acharFuncionario(funcs, p);
      const tipo: Tipo = t["Tipo"] === "Renovação da própria corretora" ? "renovacao" : "novo";
      const numero = (t["Núm. da Apólice"] ?? "").trim() || null;
      let status: Status = "vigente";
      if (t["Situação"] === "Cancelada") status = "cancelada";
      else if (t["Situação"] === "Em emissão" || !numero) status = "pendente";
      else if (fim < HOJE) status = "vencida";
      const seg = SEGURADORAS[chave(t["Seguradora"])] ?? titulo(t["Seguradora"] ?? "");
      if (!SEGURADORAS[chave(t["Seguradora"])]) avisos.push(`seguradora sem de-para (Teleport): ${t["Seguradora"]}`);
      apolices.push({
        origem: "teleport",
        idOrigem: BigInt(t["Certificado TELEPORT"]!),
        doc,
        seguradora: seg,
        ramo: RAMOS["AUTOMOVEL - CASCO"]!,
        tipo,
        status,
        numero,
        inicio,
        fim,
        emitida: dataBr(t["Data de Emissão"]),
        premioLiquido: numeroBr(t["Prêmio Líquido"]),
        premioTotal: numeroBr(t["Prêmio Total"]),
        comissao: null,
        comissaoQuiver: null,
        comissaoCorrecao: null,
        canal: f ? null : "teleport",
        lojaCodigo: null,
        lojaId: null,
        paId: null,
        viaTeleport: true,
        funcionario: f,
        produtorLoja: f || !p ? null : chave(p),
        zeroKm: t["Zero KM"] === "Sim" ? true : t["Zero KM"] === "Não" ? false : null,
        corretorOrigem: p || null,
        grupoOrigem: null,
        vip: false,
        diretoria: null,
        especial: false,
        certTeleport: null,
        primeiraParcela: null,
      });
      soTeleport++;
    }

  // ── dados do cliente: Teleport (mais completo) ──
  for (const t of linhasT) {
    const c = clientes.get(docT(t));
    if (!c) continue;
    if (c.tipo === "PF") {
      c.nascimento ??= nascimentoValido(dataBr(t["Data de Nascimento"]));
      const sx = (t["Sexo"] || t["Sexo Segurado"] || "").charAt(0).toUpperCase();
      c.sexo ??= sx === "M" || sx === "F" ? sx : null;
      c.estadoCivil ??= estadoCivil(t["Estado Civil"] ?? "");
      c.rg ??= (t["RG"] ?? "").trim() || null;
      c.profissao ??= (t["Profissão"] ?? "").trim() ? titulo(t["Profissão"]!.trim()) : null;
    }
    addEmail(c, t["E-mail"]);
    addEmail(c, t["Email Pessoal"]);
    addEmail(c, t["Email Comercial"]);
    addTel(c, t["Telefone"], false, true);
    addTel(c, t["Fone Residencial"]);
    addTel(c, t["Fone Comercial"], true);
  }

  // ── dados do cliente: cadastro do Quiver (RptClienteLista) ──
  let linhasCli = 0;
  for (const arq of fontes.clientes) {
    const m = lerXlsx(arq);
    const cab = m[0] ?? [];
    const col = (n: string) => cab.indexOf(n);
    const iDoc = col("CGC/CPF"), iTipo = col("TIPO PESSOA"), iNasc = col("DATA DE NASCIMENTO/DT. ABERTURA/FUNDAÇÃO"), iSexo = col("SEXO");
    const iEc = col("ESTADO CIVIL"), iTel = col("TELEFONE"), iTipoTel = col("TIPOS DE TELEFONE"), iPref = col("TELEFONE PREFERENCIAL");
    const iEmail = col("EMAIL"), iEmail2 = col("E-MAIL SECUNDÁRIO"), iDesat = col("E-MAIL DESATUALIZADO");
    if (iDoc < 0) continue;
    for (const l of m.slice(1)) {
      const tipoP = l[iTipo] === "Jurídica" ? "PJ" : "PF";
      const c = clientes.get(documento(l[iDoc] ?? "", tipoP));
      if (!c) continue;
      linhasCli++;
      if (c.tipo === "PF") {
        c.nascimento ??= nascimentoValido(dataExcel(l[iNasc] ?? ""));
        if (!c.estadoCivil && l[iEc] && l[iEc] !== "SOLTEIRO") c.estadoCivil = estadoCivil(l[iEc]!); // SOLTEIRO é o padrão do Quiver
        const sx = (l[iSexo] ?? "").toUpperCase();
        c.sexo ??= sx === "F" ? "F" : null; // "M" é o padrão do Quiver: só confia em F
      }
      if (l[iDesat] !== "Sim") {
        addEmail(c, l[iEmail]);
        addEmail(c, l[iEmail2]);
      }
      addTel(c, l[iTel], /COMERCIAL/i.test(l[iTipoTel] ?? ""), l[iPref] === "Sim");
    }
  }

  // ── contatos genéricos: e-mail/telefone repetido em mais de 3 clientes (naotem@naotem.com.br,
  //    o e-mail e o telefone da própria corretora, o e-mail do PA da Credi...) não é do cliente ──
  const repetidos = (lista: string[]) => {
    const m = new Map<string, number>();
    for (const x of lista) m.set(x, (m.get(x) ?? 0) + 1);
    return new Set([...m].filter(([, n]) => n > 3).map(([x]) => x));
  };
  const emailsGenericos = repetidos([...clientes.values()].flatMap((c) => c.emails));
  const telsGenericos = repetidos([...clientes.values()].flatMap((c) => c.telefones.map((t) => t.numero)));
  for (const c of clientes.values()) {
    c.emails = c.emails.filter((e) => !emailsGenericos.has(e) && !/^(naotem|nt|nao|sem|sememail|naopossui)@/.test(e));
    c.telefones = c.telefones.filter((t) => !telsGenericos.has(t.numero));
  }
  log(`Contatos genéricos descartados: e-mails ${[...emailsGenericos].join(", ")}; telefones ${[...telsGenericos].join(", ")}`);

  // ── origem e grupo de cliente ──
  const porCliente = new Map<string, Apolice[]>();
  for (const a of apolices) porCliente.set(a.doc, [...(porCliente.get(a.doc) ?? []), a]);
  for (const [doc, aps] of porCliente) {
    const c = clientes.get(doc)!;
    for (const a of aps) {
      a.lojaId = a.lojaCodigo ? (lojaPorCodigo.get(a.lojaCodigo) ?? null) : null;
      if (a.produtorLoja) a.lojaId = produtores.get(a.produtorLoja)?.lojaId ?? a.lojaId;
      if (a.canal !== "teleport") a.lojaId = null; // só o canal Teleport pede loja (a de concessionária vai para a origem)
    }
    const lojaOrigem = (a: Apolice) => {
      if (a.produtorLoja) return produtores.get(a.produtorLoja)?.lojaId ?? null;
      if (a.lojaCodigo) return lojaPorCodigo.get(a.lojaCodigo) ?? null;
      const t = linhasT.find((x) => x["Certificado TELEPORT"] && docT(x) === doc && x["SubProdutor"]);
      return t ? lojaDoVendedor(t["SubProdutor"]!) : null;
    };
    const tel = aps.filter((a) => a.viaTeleport || a.produtorLoja || a.lojaCodigo);
    const credi = aps.filter((a) => a.canal === "credi");
    if (tel.length) c.origem = { tipo: "teleport", lojaId: tel.map(lojaOrigem).find((x) => x) ?? null, paId: null };
    else if (credi.length) c.origem = { tipo: "credi", lojaId: null, paId: credi.map((a) => a.paId).find((x) => x) ?? null };
    else c.origem = { tipo: "escritorio", lojaId: null, paId: null };
    // Grupo de origem (usuário, 11/11/2026): diretor (Diretoria 1 / Diretoria 2) > VIP > Credi > Loja > Escritório.
    const diretor = aps.map((a) => a.diretoria).find((x) => x);
    c.grupo = diretor ?? (aps.some((a) => a.vip) ? "VIP" : c.origem.tipo === "credi" ? "Credi" : c.origem.tipo === "teleport" ? "Loja" : "Escritório");
    c.especial = aps.some((a) => a.especial);
  }

  // ── documentos válidos ──
  const docs = [...clientes.values()];
  const validos = new Set(
    (await prisma.$queryRaw<{ d: string }[]>`SELECT d FROM unnest(${docs.map((c) => c.doc)}::text[], ${docs.map((c) => c.tipo)}::text[]) AS x(d, t) WHERE app.cpf_cnpj_valido(d, t)`).map((x) => x.d),
  );
  const rejeitados = docs.filter((c) => !validos.has(c.doc));

  // ── relatório ──
  const conta = <T,>(xs: T[], f: (x: T) => string) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(f(x), (m.get(f(x)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
  };
  log(`\nApólices: ${apolices.length} (Quiver ${linhasQ.length}; só no Teleport ${soTeleport}; Teleport casadas com o Quiver ${teleportUsadas.size} de ${[...teleportPorCliente.values()].flat().length})`);
  log(`  status: ${conta(apolices, (a) => STATUS[a.status].nome)}`);
  log(`  tipo: ${conta(apolices, (a) => TIPOS[a.tipo].nome)}`);
  log(`  canal: ${conta(apolices, (a) => (a.canal ? CANAIS[a.canal].nome : "(sem canal)"))}`);
  log(`  Credi sem PA: ${apolices.filter((a) => a.canal === "credi" && !a.paId).length}; Teleport sem loja: ${apolices.filter((a) => a.canal === "teleport" && !a.lojaId).length}`);
  log(`  fechamento: funcionário ${apolices.filter((a) => a.funcionario).length}, produtor de loja ${apolices.filter((a) => a.produtorLoja).length}, ninguém ${apolices.filter((a) => !a.funcionario && !a.produtorLoja).length}`);
  log(`  sem fechamento (texto do Quiver): ${conta(apolices.filter((a) => !a.funcionario && !a.produtorLoja), (a) => a.corretorOrigem ?? a.grupoOrigem ?? "-").slice(0, 400)}`);
  log(`  seguradoras: ${conta(apolices, (a) => a.seguradora)}`);
  log(`  ramos: ${conta(apolices, (a) => a.ramo.nome)}`);
  log(`Clientes: ${clientes.size} (${conta(docs, (c) => c.tipo)}); rejeitados (CPF/CNPJ inválido): ${rejeitados.length} ${rejeitados.map((c) => `${c.nome} ${c.doc}`).join("; ")}`);
  log(`  origem: ${conta(docs, (c) => c.origem!.tipo + (c.origem!.tipo === "teleport" ? (c.origem!.lojaId ? " c/ loja" : " SEM loja") : c.origem!.tipo === "credi" ? (c.origem!.paId ? " c/ PA" : " SEM PA") : ""))}`);
  log(`  grupo de origem: ${conta(docs, (c) => c.grupo ?? "padrão")}; clientes Especiais: ${docs.filter((c) => c.especial).length}`);
  log(`  com nascimento ${docs.filter((c) => c.nascimento).length}, sexo ${docs.filter((c) => c.sexo).length}, e-mail ${docs.filter((c) => c.emails.length).length}, telefone ${docs.filter((c) => c.telefones.length).length} (linhas do cadastro do Quiver usadas: ${linhasCli})`);
  log(`Funcionários: ${funcs.filter((f) => f.planilha).length} da planilha + ${funcs.filter((f) => !f.planilha).length} fora dela (inativos): ${funcs.filter((f) => !f.planilha).map((f) => f.nome).join(", ")}`);
  log(`Produtores de loja: ${produtores.size} (${[...produtores.values()].filter((p) => p.cpf).length} achados nos funcionários de loja, com CPF e loja)`);
  const av = conta(avisos, (x) => x);
  if (av) log(`Avisos: ${av.slice(0, 1500)}`);
  const resultado = (gravado: Record<string, number> | null): ResultadoImportacao => ({
    mes: MES,
    simulacao: simular,
    numeros: {
      apolices: apolices.length,
      quiver: linhasQ.length,
      soTeleport,
      teleportCasadas: teleportUsadas.size,
      teleport: [...teleportPorCliente.values()].flat().length,
      clientes: clientes.size,
      rejeitados: rejeitados.length,
      canceladas: apolices.filter((a) => a.status === "cancelada").length,
      pendentes: apolices.filter((a) => a.status === "pendente").length,
    },
    gravado,
    relatorio: saida,
  });
  if (simular) {
    const dePara = new Map<string, string>();
    for (const a of apolices) if (a.corretorOrigem) dePara.set(a.corretorOrigem, a.funcionario ? a.funcionario.nome : a.produtorLoja ? "(produtor de loja)" : "-");
    log("\nDe-para do fechamento:");
    for (const [k, v] of [...dePara].sort()) log(`  ${k.padEnd(45)} → ${v}`);
    return resultado(null);
  }

  // ───────────────────────────── gravação ─────────────────────────────
  etapa("Gravando cadastros (seguradoras, ramos, funcionários)");
  const email = process.env.IMPORTAR_EMAIL;
  const usuario = await prisma.user.findFirst({
    where: op.usuarioId ? { id: op.usuarioId } : email ? { email } : { perfil: { nome: "Administrador" }, ativo: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true },
  });
  if (!usuario) throw new Error("Nenhum usuário para a auditoria (defina IMPORTAR_EMAIL).");

  const r = await comUsuario(
    { usuarioId: usuario.id },
    async (tx) => {
      const n = {
        seguradoras: 0,
        ramos: 0,
        funcionarios: 0,
        produtores: 0,
        clientes: 0,
        apolices: 0,
        puladas: 0,
        completadas: 0,
        unificadas: 0,
        vendedorMantido: 0,
        pendenciasPagamento: 0,
        pendenciasVistoria: 0,
        grupos: 0,
      };
      // cadastros simples (pelo nome)
      const idSeg = new Map<string, number>();
      for (const nome of new Set(apolices.map((a) => a.seguradora))) {
        const e = await tx.seguradora.findFirst({ where: { nome: { equals: nome, mode: "insensitive" } } });
        idSeg.set(nome, e?.id ?? (n.seguradoras++, (await tx.seguradora.create({ data: { nome } })).id));
      }
      const idRamo = new Map<string, number>();
      for (const d of new Map(apolices.map((a) => [a.ramo.nome, a.ramo])).values()) {
        const e = await tx.ramo.findFirst({ where: { nome: { equals: d.nome, mode: "insensitive" } } });
        idRamo.set(d.nome, e?.id ?? (n.ramos++, (await tx.ramo.create({ data: { nome: d.nome, dados_veiculo: !!d.veiculo, conta_producao: !d.semProducao } })).id));
      }
      for (const par of new Set(apolices.map((a) => `${idSeg.get(a.seguradora)}|${idRamo.get(a.ramo.nome)}`))) {
        const [s, rr] = par.split("|").map(Number);
        if (!(await tx.seguradora_ramo.findFirst({ where: { seguradora_id: s!, ramo_id: rr! } }))) await tx.seguradora_ramo.create({ data: { seguradora_id: s!, ramo_id: rr! } });
      }
      const idTipo = new Map<Tipo, number>();
      for (const [k, d] of Object.entries(TIPOS) as [Tipo, (typeof TIPOS)[Tipo]][]) {
        const e = await tx.tipo_seguro.findFirst({ where: { nome: { equals: d.nome, mode: "insensitive" } } });
        idTipo.set(k, e?.id ?? (await tx.tipo_seguro.create({ data: { nome: d.nome, descricao: d.descricao, exige_apolice_anterior: d.exige } })).id);
      }
      const idStatus = new Map<Status, number>();
      for (const [k, d] of Object.entries(STATUS) as [Status, (typeof STATUS)[Status]][]) {
        const e = await tx.status_apolice.findFirst({ where: { nome: { equals: d.nome, mode: "insensitive" } } });
        idStatus.set(k, e?.id ?? (await tx.status_apolice.create({ data: { nome: d.nome, efeito: d.efeito, descricao: d.descricao } })).id);
      }
      const idCanal = new Map<Canal, number>();
      for (const [k, d] of Object.entries(CANAIS) as [Canal, (typeof CANAIS)[Canal]][]) {
        const e = await tx.canal_venda.findFirst({ where: { nome: { equals: d.nome, mode: "insensitive" } } });
        if (e) {
          idCanal.set(k, e.id);
          continue;
        }
        const grupo = d.grupo ? await tx.grupo_producao.findFirst({ where: { nome: d.grupo, uso_producao: true } }) : null;
        idCanal.set(k, (await tx.canal_venda.create({ data: { nome: d.nome, descricao: d.descricao, exige_local: d.exige, grupo_producao_id: grupo?.id ?? null } })).id);
      }
      // funcionários da corretora
      for (const f of funcs) {
        const e = (f.email && (await tx.funcionario.findFirst({ where: { email: f.email } }))) || (await tx.funcionario.findFirst({ where: { nome: { equals: f.nome, mode: "insensitive" } } }));
        if (e) f.id = e.id;
        else if (f.planilha || apolices.some((a) => a.funcionario === f)) {
          n.funcionarios++;
          f.id = (
            await tx.funcionario.create({
              data: {
                nome: f.nome,
                email: f.email,
                cargo: f.cargo,
                data_nascimento: f.nascimento ? data(f.nascimento) : null,
                ativo: f.planilha,
                observacao: f.planilha ? null : "Aparece no relatório de produção do Quiver mas não na planilha de funcionários (ex-funcionário?).",
              },
            })
          ).id;
        }
      }
      // produtores de loja
      const idProdutor = new Map<string, number>();
      for (const [k, p] of produtores) {
        if (!apolices.some((a) => a.produtorLoja === k)) continue;
        const e = (p.cpf && (await tx.produtor_loja.findFirst({ where: { cpf: p.cpf } }))) || (await tx.produtor_loja.findFirst({ where: { nome: { equals: p.nome, mode: "insensitive" } } }));
        idProdutor.set(k, e?.id ?? (n.produtores++, (await tx.produtor_loja.create({ data: { nome: p.nome, cpf: p.cpf, loja_id: p.lojaId, observacao: "Produtor do relatório do Teleport." } })).id));
      }
      // origens e grupos de cliente
      const gp = await tx.grupo_producao.findMany();
      const origemTeleport = gp.find((g) => g.uso_origem && g.origem_detalhe === "loja" && !g.codigo) ?? gp.find((g) => g.uso_origem && g.origem_detalhe === "loja");
      const origemCredi = gp.find((g) => g.codigo === "CREDI")!;
      const origemEscritorio = gp.find((g) => g.codigo === "ESCRITORIO")!;
      const grupos = new Map((await tx.grupo_cliente.findMany()).map((g) => [chave(g.nome), g.id]));
      // clientes
      const idPessoa = new Map<string, number>();
      const totalClientes = docs.filter((c) => validos.has(c.doc)).length;
      let clientesFeitos = 0;
      for (const c of docs) {
        if (!validos.has(c.doc)) continue;
        if (clientesFeitos++ % 25 === 0) etapa("Gravando clientes", clientesFeitos - 1, totalClientes);
        const e = await tx.pessoa.findUnique({ where: { cpf_cnpj: c.doc }, select: { id: true, especial: true } });
        if (e) {
          idPessoa.set(c.doc, e.id);
          // --grupos: refaz o grupo de origem de quem já existe e marca Especial (cliente existente não
          // muda sem isso; Especial nunca é desmarcado)
          if (refazerGrupos && c.grupo && grupos.get(chave(c.grupo))) {
            await tx.pessoa.update({
              where: { id: e.id },
              data: { grupo_cliente_id: grupos.get(chave(c.grupo))!, ...(c.especial && !e.especial ? { especial: true, especial_motivo: MOTIVO_ESPECIAL } : {}) },
            });
            n.grupos++;
          }
          continue;
        }
        const o = c.origem!;
        const origem = o.tipo === "teleport" && origemTeleport ? origemTeleport : o.tipo === "credi" ? origemCredi : origemEscritorio;
        const principal = c.telefones.findIndex((t) => t.principal);
        const pf = c.tipo === "PF";
        const p = await tx.pessoa.create({
          data: {
            nome: c.nome || "(sem nome)",
            tipo_pessoa: c.tipo,
            cpf_cnpj: c.doc,
            data_nascimento: pf && c.nascimento ? data(c.nascimento) : null,
            sexo: pf ? c.sexo : null,
            estado_civil: pf ? c.estadoCivil : null,
            rg: pf ? c.rg : null,
            profissao: pf ? c.profissao : null,
            ...(c.grupo && grupos.get(chave(c.grupo)) ? { grupo_cliente_id: grupos.get(chave(c.grupo))! } : {}),
            ...(c.especial ? { especial: true, especial_motivo: MOTIVO_ESPECIAL } : {}),
            origem_id: origem.id,
            origem_loja_id: origem === origemTeleport && origem.origem_detalhe === "loja" ? o.lojaId : null,
            origem_pa_credi_id: origem === origemCredi ? o.paId : null,
            pessoa_email: { create: c.emails.slice(0, 5).map((email, i) => ({ email, principal: i === 0 })) },
            pessoa_telefone: {
              create: c.telefones.slice(0, 6).map((t, i) => ({ numero: t.numero, tipo: tipoTelefone(t.numero, t.comercial), principal: principal >= 0 ? i === principal : i === 0 })),
            },
          },
          select: { id: true },
        });
        idPessoa.set(c.doc, p.id);
        n.clientes++;
      }
      // apólices
      let apolicesFeitas = 0;
      /** Apólice nova nesta importação (criada ou unificada) -> id, para as pendências do fim. */
      const gravadas: { a: Apolice; id: number; pessoa: number }[] = [];
      for (const a of apolices) {
        if (apolicesFeitas++ % 25 === 0) etapa("Gravando apólices", apolicesFeitas - 1, apolices.length);
        const pessoa = idPessoa.get(a.doc);
        if (!pessoa) continue;
        // Já gravada (importação anterior): completa SÓ o que está vazio (usuário, 16/11/2026: importar
        // Quiver e Teleport separados; o que foi preenchido ou corrigido na tela não muda).
        const existente = await tx.apolice.findFirst({ where: { origem: a.origem, id_origem: a.idOrigem }, select: CAMPOS_COMPLETAR });
        // Apólice do Quiver que já entrou antes como "só Teleport" (Teleport importado primeiro): unifica.
        const soTeleportGravada =
          !existente && a.certTeleport != null ? await tx.apolice.findFirst({ where: { origem: "teleport", id_origem: a.certTeleport }, select: CAMPOS_COMPLETAR }) : null;
        const alvo = existente ?? soTeleportGravada;
        if (alvo) {
          const vazios = completarVazios(alvo, a, {
            canal: a.canal ? idCanal.get(a.canal)! : null,
            produtor: a.produtorLoja ? idProdutor.get(a.produtorLoja)! : null,
          });
          // Proposta sem número que agora tem número: deixa de ser "pendente" (o status segue o número).
          if (vazios.numero && alvo.status_apolice_id === idStatus.get("pendente") && a.status !== "pendente") vazios.status_apolice_id = idStatus.get(a.status)!;
          // Vendedor diferente do que a importação acharia: fica o que está gravado (só conta, para o relatório).
          const produtorId = a.produtorLoja ? idProdutor.get(a.produtorLoja)! : null;
          if (
            (alvo.funcionario_id && ((a.funcionario && a.funcionario.id !== alvo.funcionario_id) || produtorId)) ||
            (alvo.produtor_loja_id && (a.funcionario || (produtorId && produtorId !== alvo.produtor_loja_id)))
          )
            n.vendedorMantido++;
          let dados: Prisma.apoliceUncheckedUpdateInput = vazios;
          if (soTeleportGravada) {
            dados = {
              ...vazios,
              origem: a.origem,
              id_origem: a.idOrigem,
              pessoa_id: pessoa,
              seguradora_id: idSeg.get(a.seguradora)!,
              ramo_id: idRamo.get(a.ramo.nome)!,
              tipo_seguro_id: idTipo.get(a.tipo)!,
              status_apolice_id: idStatus.get(a.status)!,
              numero: a.numero ?? alvo.numero,
              inicio_vigencia: data(a.inicio),
              fim_vigencia: data(a.fim),
              premio_liquido: a.premioLiquido,
              premio_total: a.premioTotal,
              comissao: a.comissao,
              comissao_quiver: a.comissaoQuiver,
              comissao_correcao: a.comissaoCorrecao,
              grupo_producao_origem: a.grupoOrigem,
            };
            n.unificadas++;
          } else if (Object.keys(vazios).length) n.completadas++;
          else n.puladas++;
          if (Object.keys(dados).length) await tx.apolice.update({ where: { id: alvo.id }, data: dados });
          // Unificada = a apólice do Quiver chegando agora (pendências novas); já gravada antes, não.
          if (soTeleportGravada) gravadas.push({ a, id: alvo.id, pessoa });
          continue;
        }
        const criada = await tx.apolice.create({
          select: { id: true },
          data: {
            pessoa_id: pessoa,
            origem: a.origem,
            id_origem: a.idOrigem,
            seguradora_id: idSeg.get(a.seguradora)!,
            ramo_id: idRamo.get(a.ramo.nome)!,
            tipo_seguro_id: idTipo.get(a.tipo)!,
            status_apolice_id: idStatus.get(a.status)!,
            numero: a.numero,
            inicio_vigencia: data(a.inicio),
            fim_vigencia: data(a.fim),
            emitida_em: a.emitida ? data(a.emitida) : null,
            premio_liquido: a.premioLiquido,
            premio_total: a.premioTotal,
            comissao: a.comissao,
            comissao_quiver: a.comissaoQuiver,
            comissao_correcao: a.comissaoCorrecao,
            canal_venda_id: a.canal ? idCanal.get(a.canal)! : null,
            loja_id: a.canal === "teleport" ? a.lojaId : null,
            pa_credi_id: a.canal === "credi" ? a.paId : null,
            via_teleport: a.viaTeleport,
            funcionario_id: a.funcionario?.id ?? null,
            produtor_loja_id: a.produtorLoja ? idProdutor.get(a.produtorLoja)! : null,
            veiculo_zero_km: a.zeroKm,
            corretor_origem: a.corretorOrigem,
            grupo_producao_origem: a.grupoOrigem,
            grupo_producao_id: origemEscritorio.id, // recalculado pelo gatilho (canal / produtor / Teleport)
          },
        });
        n.apolices++;
        gravadas.push({ a, id: criada.id, pessoa });
      }
      // Pendências (usuário, 16/11/2026), só de apólice NOVA. Uma por apólice: não recria nem mexe na baixa.
      //  - 1º pagamento (financeiro): toda apólice do Quiver com a 1ª parcela, menos a cancelada;
      //  - vistoria (administrativo): Auto, seguro novo, que não é zero km, menos a cancelada.
      etapa("Criando pendências");
      const corte = new Date(Date.now() - DIAS_PENDENCIA * 86_400_000).toISOString().slice(0, 10);
      n.pendenciasPagamento = (
        await tx.pendencia_pagamento.createMany({
          skipDuplicates: true,
          data: gravadas
            .filter(({ a }) => a.primeiraParcela && a.status !== "cancelada" && (a.primeiraParcela.vencimento ?? a.inicio) >= corte)
            .map(({ a, id }) => ({
              apolice_id: id,
              vencimento: a.primeiraParcela!.vencimento ? data(a.primeiraParcela!.vencimento) : null,
              forma_pagamento: a.primeiraParcela!.forma,
              quantidade_parcelas: a.primeiraParcela!.parcelas,
            })),
        })
      ).count;
      n.pendenciasVistoria = (
        await tx.pendencia_documento.createMany({
          skipDuplicates: true,
          data: gravadas
            .filter(({ a }) => a.ramo.nome === "Auto" && a.tipo === "novo" && a.zeroKm !== true && a.status !== "cancelada" && a.inicio >= corte)
            .map(({ a, id, pessoa }) => ({
              pessoa_id: pessoa,
              apolice_id: id,
              tipo: "vistoria",
              descricao: "Vistoria do veículo (seguro novo de Auto)",
              origem: "automatica",
            })),
        })
      ).count;
      etapa("Completando lojas e finalizando");
      // completa a loja que faltava, quando o produtor de loja já tem loja na tela (pode rodar de novo
      // depois de preencher a loja dos produtores): apólice do canal Teleport e origem do cliente Teleport
      const lojasApolice = await tx.$executeRaw`
        UPDATE app.apolice a SET loja_id = pl.loja_id
          FROM app.produtor_loja pl, app.canal_venda cv
         WHERE pl.id = a.produtor_loja_id AND cv.id = a.canal_venda_id AND cv.exige_local = 'loja'
           AND a.loja_id IS NULL AND pl.loja_id IS NOT NULL`;
      const lojasOrigem = await tx.$executeRaw`
        UPDATE app.pessoa p SET origem_loja_id = x.loja_id
          FROM (SELECT DISTINCT ON (a.pessoa_id) a.pessoa_id, coalesce(a.loja_id, pl.loja_id) AS loja_id
                  FROM app.apolice a LEFT JOIN app.produtor_loja pl ON pl.id = a.produtor_loja_id
                 WHERE coalesce(a.loja_id, pl.loja_id) IS NOT NULL
                 ORDER BY a.pessoa_id, a.inicio_vigencia, a.id) x, app.grupo_producao g
         WHERE x.pessoa_id = p.id AND g.id = p.origem_id AND g.origem_detalhe = 'loja' AND p.origem_loja_id IS NULL`;
      return { ...n, lojasApolice, lojasOrigem };
    },
    { timeout: 900_000, maxWait: 30_000 },
  );
  log(`\nGravado (auditoria em nome de ${usuario.email}):`, r);
  return resultado(r);
}
