import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { ErroNegocio } from '../util/erros';
import { chamarIntegracao, integracoesAtivas, type Integracao } from '../integrations/api-externa';

/**
 * Veículo da cotação de Auto (usuário, 09/11/2026).
 *
 * - FIPE: API aberta (integração tipo FIPE), marcas › modelos › anos › valor.
 *   Respostas guardadas em memória por algumas horas (a tabela muda 1x/mês).
 * - Placa/chassi: provedor PAGO (integração tipo VEICULO), desligado até
 *   alguém contratar, preencher a URL e a chave. Resposta guardada em
 *   integracao.veiculo_cache. Como cada provedor responde num formato, a
 *   leitura procura os nomes de campo mais comuns; ao contratar, ajustar aqui.
 * - Chassi: sem provedor, ainda dá para tirar do próprio chassi (VIN) o ano
 *   do modelo e o fabricante.
 */

export type TipoFipe = 'carros' | 'motos' | 'caminhoes';
export const TIPOS_FIPE: TipoFipe[] = ['carros', 'motos', 'caminhoes'];

// ─────────────────────────── FIPE ───────────────────────────

const CACHE_FIPE_MS = 6 * 60 * 60 * 1000;
const cacheFipe = new Map<string, { ate: number; dados: unknown }>();

/** Erro de veículo/FIPE: responde { erro: 'invalido', mensagem }; 502 por padrão (a API externa falhou). */
export class ErroVeiculo extends ErroNegocio {
  constructor(mensagem: string, status = 502) {
    super(mensagem, status, 'invalido');
  }
}

async function integracaoFipe(): Promise<Integracao> {
  const [i] = await integracoesAtivas('FIPE');
  if (!i) throw new ErroVeiculo('Consulta à tabela FIPE desligada (Configurações › Integrações).', 503);
  return i;
}

/** GET na API FIPE com cache em memória. `caminho` começa com /carros/... */
export async function fipe<T>(caminho: string, usuarioId?: string | null): Promise<T> {
  const guardado = cacheFipe.get(caminho);
  if (guardado && guardado.ate > Date.now()) return guardado.dados as T;
  const integ = await integracaoFipe();
  const url = `${(integ.base_url ?? '').replace(/\/+$/, '')}${caminho}`;
  const r = await chamarIntegracao(integ, url, { caminho }, usuarioId);
  if (r.erro || r.status === null || r.status >= 400) {
    throw new ErroVeiculo(
      r.status === 404 ? 'Não encontrado na tabela FIPE.' : `A tabela FIPE não respondeu (${r.erro ?? `HTTP ${r.status}`}). Tente de novo.`,
      r.status === 404 ? 404 : 502,
    );
  }
  cacheFipe.set(caminho, { ate: Date.now() + CACHE_FIPE_MS, dados: r.corpo });
  return r.corpo as T;
}

/** "R$ 59.777,00" -> 59777 */
export function valorFipe(texto: unknown): number | null {
  const s = String(texto ?? '')
    .replace(/[^\d,]/g, '')
    .replace(',', '.');
  const n = Number(s);
  return s && Number.isFinite(n) ? n : null;
}

// ─────────────────────────── Chassi (VIN) ───────────────────────────

/** Fabricantes pelo início do chassi (WMI) — os mais comuns no Brasil. */
const WMI: Record<string, string> = {
  '9BW': 'Volkswagen',
  '8AW': 'Volkswagen',
  '9BG': 'Chevrolet',
  '8AG': 'Chevrolet',
  '9BD': 'Fiat',
  '8AP': 'Fiat',
  '9BF': 'Ford',
  '8AF': 'Ford',
  '9BR': 'Toyota',
  '8AJ': 'Toyota',
  '93H': 'Honda',
  '9C2': 'Honda (moto)',
  '9C6': 'Yamaha (moto)',
  '93Y': 'Renault',
  '8A1': 'Renault',
  '94D': 'Nissan',
  '9BH': 'Hyundai',
  '936': 'Peugeot',
  '935': 'Citroën',
  '8AD': 'Peugeot',
  '93X': 'Mitsubishi',
  '9BM': 'Mercedes-Benz',
  '8AC': 'Mercedes-Benz',
  '93U': 'Audi',
  '9BS': 'Scania',
  '9BV': 'Volvo',
  '98M': 'BMW',
  LGX: 'BYD',
  LC0: 'BYD',
  LVV: 'Chery',
};

const LETRAS_ANO = 'ABCDEFGHJKLMNPRSTVWXY';

/** Chassi válido: 17 caracteres, sem I, O, Q. */
export const chassiValido = (c: string) => /^[A-HJ-NPR-Z0-9]{17}$/.test(c);

/**
 * Ano do modelo pela 10ª posição do chassi (padrão internacional, ciclos de
 * 30 anos): escolhe o ano mais recente que não passe do ano que vem.
 */
export function anoModeloDoChassi(chassi: string, hoje = new Date()): number | null {
  const ch = chassi[9];
  if (!ch) return null;
  const limite = hoje.getFullYear() + 1;
  let base: number | null = null;
  const i = LETRAS_ANO.indexOf(ch);
  if (i >= 0) base = 1980 + i;
  else if (/[1-9]/.test(ch)) base = 2000 + Number(ch);
  if (base === null) return null;
  let ano = base;
  while (ano + 30 <= limite) ano += 30;
  return ano;
}

export function decodificarChassi(chassi: string) {
  return { fabricante: WMI[chassi.slice(0, 3)] ?? null, anoModelo: anoModeloDoChassi(chassi) };
}

// ─────────────────────────── Placa ───────────────────────────

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23), sem traço, maiúscula. */
export const normalizarPlaca = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const placaValida = (p: string) => /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(p);

// ─────────────────────────── Consulta por placa/chassi (provedor pago) ───────────────────────────

export interface DadosVeiculo {
  placa: string | null;
  chassi: string | null;
  renavam: string | null;
  marca: string | null;
  modelo: string | null;
  anoFabricacao: number | null;
  anoModelo: number | null;
  combustivel: string | null;
  cor: string | null;
  fipeCodigo: string | null;
  fipeValor: number | null;
  uf: string | null;
  municipio: string | null;
}

/** Procura, em qualquer nível do JSON, o primeiro campo com um destes nomes (sem acento/caixa). */
function campo(obj: unknown, nomes: string[]): unknown {
  const alvo = new Set(nomes.map((n) => n.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const fila: unknown[] = [obj];
  while (fila.length) {
    const atual = fila.shift();
    if (!atual || typeof atual !== 'object') continue;
    for (const [k, v] of Object.entries(atual as Record<string, unknown>)) {
      if (alvo.has(k.toLowerCase().replace(/[^a-z0-9]/g, '')) && v !== null && v !== '' && typeof v !== 'object') return v;
    }
    for (const v of Object.values(atual as Record<string, unknown>)) if (v && typeof v === 'object') fila.push(v);
  }
  return null;
}

const texto = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v).trim());
const ano = (v: unknown) => {
  const n = Number(String(v ?? '').slice(0, 4));
  return Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : null;
};

/** Lê a resposta do provedor (formato varia): nomes de campo mais comuns. */
export function lerRespostaVeiculo(corpo: unknown): DadosVeiculo {
  const fipeValorBruto = campo(corpo, ['valorFipe', 'valor_fipe', 'fipeValor', 'texto_valor', 'valor']);
  return {
    placa: texto(campo(corpo, ['placa', 'plate'])),
    chassi: texto(campo(corpo, ['chassi', 'chassis', 'vin'])),
    renavam: texto(campo(corpo, ['renavam'])),
    marca: texto(campo(corpo, ['marca', 'MARCA', 'brand', 'fabricante'])),
    modelo: texto(campo(corpo, ['modelo', 'MODELO', 'model', 'versao', 'marcaModelo'])),
    anoFabricacao: ano(campo(corpo, ['anoFabricacao', 'ano_fabricacao', 'ano'])),
    anoModelo: ano(campo(corpo, ['anoModelo', 'ano_modelo', 'modelYear'])),
    combustivel: texto(campo(corpo, ['combustivel', 'fuel'])),
    cor: texto(campo(corpo, ['cor', 'color'])),
    fipeCodigo: texto(campo(corpo, ['codigoFipe', 'codigo_fipe', 'fipeCodigo', 'fipe_codigo', 'codigo_fipe_modelo'])),
    fipeValor: typeof fipeValorBruto === 'number' ? fipeValorBruto : valorFipe(fipeValorBruto),
    uf: texto(campo(corpo, ['uf', 'estado'])),
    municipio: texto(campo(corpo, ['municipio', 'cidade'])),
  };
}

/**
 * Consulta por placa ou chassi no provedor (integração VEICULO ativa).
 * Devolve null quando não há provedor configurado. Usa o cache.
 */
export async function consultarVeiculo(
  tipo: 'placa' | 'chassi',
  valor: string,
  usuarioId?: string | null,
): Promise<{ dados: DadosVeiculo; doCache: boolean; integracao: string } | null> {
  const chave = `${tipo}:${valor}`;
  const guardado = await prisma.veiculo_cache.findUnique({ where: { chave }, include: { integracao: { select: { nome: true } } } });
  if (guardado) return { dados: lerRespostaVeiculo(guardado.dados), doCache: true, integracao: guardado.integracao?.nome ?? 'cache' };

  const provedores = await integracoesAtivas('VEICULO');
  if (!provedores.length) return null;
  let ultimoErro = 'sem resposta';
  for (const integ of provedores) {
    const url = `${(integ.base_url ?? '').replace(/\/+$/, '')}/${tipo}/${encodeURIComponent(valor)}`;
    // Log sem o valor completo (placa/chassi identificam o cliente).
    const r = await chamarIntegracao(integ, url, { tipo, valor: `${valor.slice(0, 3)}***` }, usuarioId);
    if (r.status === 404) throw new ErroVeiculo(`Nenhum veículo encontrado com ${tipo === 'placa' ? 'a placa' : 'o chassi'} ${valor}.`, 404);
    if (r.erro || r.status === null || r.status >= 400) {
      ultimoErro = r.erro ?? `HTTP ${r.status}`;
      continue;
    }
    await prisma.veiculo_cache.upsert({
      where: { chave },
      create: { chave, tipo, dados: r.corpo as Prisma.InputJsonValue, integracao_id: integ.id },
      update: { dados: r.corpo as Prisma.InputJsonValue, integracao_id: integ.id, consultado_em: new Date() },
    });
    return { dados: lerRespostaVeiculo(r.corpo), doCache: false, integracao: integ.codigo };
  }
  throw new ErroVeiculo(`A consulta do veículo falhou (${ultimoErro}). Preencha pela tabela FIPE.`);
}

// ─────────────────────────── Para a tela (routes/veiculos.ts) ───────────────────────────

const tipoFipe = (v: unknown): TipoFipe => (TIPOS_FIPE.includes(v as TipoFipe) ? (v as TipoFipe) : 'carros');
const codigo = (v: unknown) =>
  String(v ?? '')
    .replace(/[^0-9A-Za-z-]/g, '')
    .slice(0, 20);

export async function fipeMarcas(q: { tipo?: string }, usuarioId: string) {
  const l = await fipe<{ codigo: string; nome: string }[]>(`/${tipoFipe(q.tipo)}/marcas`, usuarioId);
  return l.map((m) => ({ codigo: String(m.codigo), nome: m.nome }));
}

export async function fipeModelos(q: { tipo?: string; marca?: string }, usuarioId: string) {
  const r = await fipe<{ modelos: { codigo: number | string; nome: string }[] }>(`/${tipoFipe(q.tipo)}/marcas/${codigo(q.marca)}/modelos`, usuarioId);
  return r.modelos.map((m) => ({ codigo: String(m.codigo), nome: m.nome }));
}

export async function fipeAnos(q: { tipo?: string; marca?: string; modelo?: string }, usuarioId: string) {
  const l = await fipe<{ codigo: string; nome: string }[]>(`/${tipoFipe(q.tipo)}/marcas/${codigo(q.marca)}/modelos/${codigo(q.modelo)}/anos`, usuarioId);
  // 32000 = "Zero KM" na FIPE
  return l.map((a) => ({ codigo: a.codigo, nome: a.nome.replace(/^32000/, 'Zero KM') }));
}

export async function fipeValor(q: { tipo?: string; marca?: string; modelo?: string; ano?: string }, usuarioId: string) {
  const v = await fipe<{ Valor: string; Marca: string; Modelo: string; AnoModelo: number; Combustivel: string; CodigoFipe: string; MesReferencia: string }>(
    `/${tipoFipe(q.tipo)}/marcas/${codigo(q.marca)}/modelos/${codigo(q.modelo)}/anos/${codigo(q.ano)}`,
    usuarioId,
  );
  return {
    valor: valorFipe(v.Valor),
    marca: v.Marca,
    modelo: v.Modelo,
    anoModelo: v.AnoModelo === 32000 ? null : v.AnoModelo,
    zeroKm: v.AnoModelo === 32000,
    combustivel: v.Combustivel,
    codigoFipe: v.CodigoFipe,
    referencia: v.MesReferencia,
  };
}

/**
 * Consulta o veículo por placa ou chassi. Sem provedor configurado devolve disponivel=false (a tela
 * orienta preencher pela FIPE); com chassi, sempre devolve o que dá para ler do próprio chassi
 * (fabricante e ano do modelo). Placa/chassi inválido: ErroVeiculo 400.
 */
export async function consultarParaTela(q: { placa?: string; chassi?: string }, usuarioId: string) {
  let tipo: 'placa' | 'chassi';
  let valor: string;
  if (q.chassi) {
    valor = String(q.chassi)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!chassiValido(valor)) throw new ErroVeiculo('Chassi inválido: são 17 letras/números, sem I, O e Q.', 400);
    tipo = 'chassi';
  } else {
    valor = normalizarPlaca(String(q.placa ?? ''));
    if (!placaValida(valor)) throw new ErroVeiculo('Placa inválida. Use ABC1234 ou ABC1D23 (Mercosul).', 400);
    tipo = 'placa';
  }
  const decodificado = tipo === 'chassi' ? decodificarChassi(valor) : null;
  const provedor = (await integracoesAtivas('VEICULO')).length > 0;
  const r = await consultarVeiculo(tipo, valor, usuarioId);
  if (!r) {
    return {
      disponivel: false,
      mensagem: provedor
        ? 'A consulta não trouxe dados.'
        : 'Consulta por placa/chassi ainda não contratada (Configurações › Integrações › veiculo_placa). Escolha o veículo na tabela FIPE.',
      decodificado,
    };
  }
  return { disponivel: true, doCache: r.doCache, fonte: r.integracao, dados: r.dados, decodificado };
}
