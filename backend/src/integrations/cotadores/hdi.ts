import { exigirSegredo, numero, parametro, requisitar, segredo, urlBase } from './http';
import { ErroCotador, type ContextoCotador, type Cotador, type DadosCotacao, type Oferta, type ResultadoCotacao } from './tipos';

/**
 * HDI — REST/JSON (https://developers.hdi.com.br, lido em 24/11/2026).
 *
 * Fluxo: POST /corporate/security/v3/authorize (clientId + clientSecret → code)
 *      → POST /corporate/security/v3/token (code → JWT; expiresIn em milissegundos)
 *      → GET  /marketplace/offer/v1/vehicles/models?fipe=... (id do modelo e combustível na HDI)
 *      → POST /marketplace/offer/v1/offers (devolve 3 ofertas: AutoPerfil Mercado Referenciado,
 *        AutoPerfil Mercado Determinado e Auto Básico).
 * Toda chamada leva ?key=<HDI_API_KEY> e os cabeçalhos X-Application-Id / X-Company-Id / X-User-Id.
 *
 * .env (fornecidos pela HDI depois do NDA): HDI_CLIENT_ID, HDI_CLIENT_SECRET, HDI_API_KEY,
 * HDI_APPLICATION_ID, HDI_COMPANY_ID, HDI_USER_ID; da corretora na HDI: HDI_SUCURSAL, HDI_SUSEP.
 * Opcionais: HDI_GRANT_TYPE (padrão client_credentials), HDI_APPLICATION_CODE.
 *
 * O que ainda depende da homologação (padrões tirados da collection Postman da HDI, ajustáveis em
 * integracao.configuracao sem publicar código):
 *  - "segmento": produto/composição (padrão 1/1/3 = Auto Perfil);
 *  - "coberturas": cobertura, franquia, garantias (RCF) e adicionais;
 *  - "questionarioCondutor" / "questionarioVeiculo": respostas padrão do questionário de risco;
 *  - "respostasPorCampo": liga um dado da cotação (garagem, uso...) ao id de resposta da HDI;
 *  - "ofertaPreferida": parte do nome da oferta levada para a tabela (padrão "Referenciado").
 */

const SEGREDOS = ['CLIENT_ID', 'CLIENT_SECRET', 'API_KEY', 'APPLICATION_ID', 'COMPANY_ID', 'USER_ID', 'SUCURSAL', 'SUSEP'];

const PADRAO = {
  segmento: [{ id: '1', components: [{ id: '1', compositions: [{ id: '3' }] }] }],
  coberturas: [
    {
      id: 8,
      deductibleID: 9,
      guarantees: [
        { id: '4', isValue: { amount: 90, currency: 'BRL' } },
        { id: '55', isValue: { amount: 100000, currency: 'BRL' } },
        { id: '56', isValue: { amount: 50000, currency: 'BRL' } },
      ],
      additionals: [{ id: '283' }, { id: '275' }],
      accessories: [],
      protections: [],
    },
  ],
  questionarioCondutor: [
    { questionId: '1', answerId: '4' },
    { questionId: '2', answerId: '13' },
    { questionId: '3', answerId: '14' },
  ],
  questionarioVeiculo: [
    { questionId: '8', answerId: '51' },
    { questionId: '9', answerId: '43' },
    { questionId: '13', answerId: '48' },
  ],
  /** % da FIPE (Valor de Mercado Referenciado) */
  percentualFipe: 100,
  tipoDocumentoCpf: 1,
  tipoDocumentoCnpj: 2,
  tipoContatoEmail: 3,
  tipoContatoTelefone: 2,
  ofertaPreferida: 'Referenciado',
};

/** Liga um dado da cotação a uma resposta do questionário HDI (preencher depois da homologação). */
interface RespostaPorCampo {
  alvo: 'condutor' | 'veiculo';
  questionId: string;
  campo: 'garagemCasa' | 'garagemTrabalho' | 'uso' | 'jovemCondutor' | 'zeroKm' | 'blindado' | 'kitGas';
  /** valor do campo (sim, nao, nao_usa, particular, true...) → answerId */
  respostas: Record<string, string>;
}

// Token em memória por integração (o JWT dura o "expiresIn" da HDI).
const tokens = new Map<number, { token: string; ate: number }>();

function cabecalhos(ctx: ContextoCotador): Record<string, string> {
  return {
    'X-Application-Id': exigirSegredo(ctx, 'APPLICATION_ID'),
    'X-Company-Id': exigirSegredo(ctx, 'COMPANY_ID'),
    'X-User-Id': exigirSegredo(ctx, 'USER_ID'),
    'Content-Type': 'application/json',
    accept: 'application/json',
  };
}

const comChave = (ctx: ContextoCotador, url: string) => `${url}${url.includes('?') ? '&' : '?'}key=${encodeURIComponent(exigirSegredo(ctx, 'API_KEY'))}`;

/** Mensagem de erro da HDI (ApiErrorResponse varia: message / description / errors[]). */
function mensagemErro(json: unknown, texto: string, status: number): string {
  const j = json as Record<string, unknown> | null;
  const errs = Array.isArray(j?.errors) ? (j.errors as Record<string, unknown>[]) : [];
  const m =
    (typeof j?.message === 'string' && j.message) ||
    (typeof j?.description === 'string' && j.description) ||
    errs
      .map((e) => e.message ?? e.description)
      .filter(Boolean)
      .join('; ') ||
    (typeof (j?.error as Record<string, unknown>)?.message === 'string' && String((j?.error as Record<string, unknown>).message)) ||
    texto.slice(0, 200);
  return `HDI respondeu ${status}${m ? `: ${m}` : ''}`;
}

async function token(ctx: ContextoCotador, renovar = false): Promise<string> {
  const guardado = tokens.get(ctx.integ.id);
  if (!renovar && guardado && guardado.ate > Date.now()) return guardado.token;
  const base = urlBase(ctx);
  const h = cabecalhos(ctx);

  const a = await requisitar(ctx, {
    metodo: 'POST',
    url: comChave(ctx, `${base}/corporate/security/v3/authorize`),
    headers: h,
    corpo: JSON.stringify({
      clientId: exigirSegredo(ctx, 'CLIENT_ID'),
      clientSecret: exigirSegredo(ctx, 'CLIENT_SECRET'),
      grantType: segredo(ctx, 'GRANT_TYPE') ?? 'client_credentials',
    }),
    logExtra: { etapa: 'autorizacao' },
  });
  const code = (a.json as { code?: string } | null)?.code;
  if (a.status >= 400 || !code) throw new ErroCotador(`Autorização na HDI falhou. ${mensagemErro(a.json, a.texto, a.status)}`);

  const appCode = segredo(ctx, 'APPLICATION_CODE');
  const t = await requisitar(ctx, {
    metodo: 'POST',
    url: comChave(ctx, `${base}/corporate/security/v3/token`),
    headers: h,
    corpo: JSON.stringify(appCode ? { code, applicationCode: appCode } : { code }),
    logExtra: { etapa: 'token' },
  });
  const r = t.json as { token?: string; expiresIn?: string | number } | null;
  if (t.status >= 400 || !r?.token) throw new ErroCotador(`Token da HDI não veio. ${mensagemErro(t.json, t.texto, t.status)}`);
  const validade = Number(r.expiresIn) > 0 ? Number(r.expiresIn) : 30 * 60_000;
  tokens.set(ctx.integ.id, { token: r.token, ate: Date.now() + validade - 60_000 });
  return r.token;
}

/** GET/POST autenticado; se o token expirou (401), renova uma vez. */
async function chamar(ctx: ContextoCotador, metodo: 'GET' | 'POST', caminho: string, corpo?: unknown, logExtra?: Record<string, unknown>) {
  const url = comChave(ctx, `${urlBase(ctx)}${caminho}`);
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const jwt = await token(ctx, tentativa > 0);
    const r = await requisitar(ctx, {
      metodo,
      url,
      headers: { ...cabecalhos(ctx), Authorization: `Bearer ${jwt}` },
      corpo: corpo === undefined ? undefined : JSON.stringify(corpo),
      logExtra,
    });
    if (r.status !== 401 || tentativa > 0) return r;
    tokens.delete(ctx.integ.id);
  }
  throw new ErroCotador('HDI recusou o token.');
}

interface ModeloHdi {
  model?: {
    id?: number;
    description?: string;
    fipeCode?: string;
    insurable?: boolean;
    fuelType?: { code?: number; id?: number; description?: string };
    yearsModel?: { year?: string }[];
  };
}

async function modeloVeiculo(ctx: ContextoCotador, d: DadosCotacao) {
  const a = d.auto!;
  const busca = a.fipeCodigo ? `fipe=${encodeURIComponent(a.fipeCodigo)}` : a.chassi ? `chassi=${encodeURIComponent(a.chassi)}` : null;
  if (!busca) throw new ErroCotador('Informe o código FIPE (ou o chassi) do veículo na aba Veículo e perfil.');
  const r = await chamar(ctx, 'GET', `/marketplace/offer/v1/vehicles/models?${busca}`, undefined, { etapa: 'veiculo', busca: busca.split('=')[0] });
  if (r.status === 404) throw new ErroCotador(`Veículo não encontrado na HDI (${a.fipeCodigo ?? a.chassi}).`, 'recusada');
  if (r.status >= 400) throw new ErroCotador(mensagemErro(r.json, r.texto, r.status));
  const lista = (Array.isArray(r.json) ? r.json : []) as ModeloHdi[];
  const ano = String(a.anoModelo ?? '');
  const doAno = lista.filter((x) => !ano || (x.model?.yearsModel ?? []).some((y) => String(y.year) === ano));
  const escolhido = (doAno.length ? doAno : lista).find((x) => x.model?.insurable !== false && x.model?.id);
  if (!escolhido?.model?.id) throw new ErroCotador(`A HDI não aceita este veículo${ano ? ` no ano ${ano}` : ''}.`, 'recusada');
  const m = escolhido.model;
  return { id: m.id!, combustivel: m.fuelType?.code ?? m.fuelType?.id ?? null, combustivelDescricao: m.fuelType?.description ?? null };
}

function respostas(ctx: ContextoCotador, d: DadosCotacao, alvo: 'condutor' | 'veiculo') {
  const base = parametro(
    ctx,
    alvo === 'condutor' ? 'questionarioCondutor' : 'questionarioVeiculo',
    alvo === 'condutor' ? PADRAO.questionarioCondutor : PADRAO.questionarioVeiculo,
  );
  const porId = new Map(base.map((q) => [String(q.questionId), String(q.answerId)]));
  const a = d.auto!;
  const valores: Record<RespostaPorCampo['campo'], unknown> = {
    garagemCasa: a.garagemCasa,
    garagemTrabalho: a.garagemTrabalho,
    uso: a.uso,
    jovemCondutor: a.jovemCondutor,
    zeroKm: a.zeroKm,
    blindado: a.blindado,
    kitGas: a.kitGas,
  };
  for (const r of parametro<RespostaPorCampo[]>(ctx, 'respostasPorCampo', [])) {
    if (r.alvo !== alvo) continue;
    const v = valores[r.campo];
    const resposta = v === null || v === undefined ? undefined : r.respostas[String(v)];
    if (resposta) porId.set(String(r.questionId), String(resposta));
  }
  return [...porId].map(([questionId, answerId]) => ({ questionId, answerId }));
}

function corpoOfertas(ctx: ContextoCotador, d: DadosCotacao, modelo: { id: number; combustivel: number | null; combustivelDescricao: string | null }) {
  const s = d.segurado;
  const a = d.auto!;
  const pj = s.tipo === 'PJ';
  const tipoDoc = pj ? parametro(ctx, 'tipoDocumentoCnpj', PADRAO.tipoDocumentoCnpj) : parametro(ctx, 'tipoDocumentoCpf', PADRAO.tipoDocumentoCpf);
  const contatos = [
    s.email ? { type: { id: parametro(ctx, 'tipoContatoEmail', PADRAO.tipoContatoEmail) }, data: s.email, isAllowCampaign: false } : null,
    s.celular || s.telefone
      ? { type: { id: parametro(ctx, 'tipoContatoTelefone', PADRAO.tipoContatoTelefone) }, data: s.celular ?? s.telefone, isAllowCampaign: false }
      : null,
  ].filter(Boolean);
  const e = s.endereco;
  const condutor = a.condutor;
  if (!condutor?.cpf || !condutor.nascimento) throw new ErroCotador('Informe CPF e nascimento do condutor principal (aba Veículo e perfil).');

  return {
    prospect: {
      name: s.nome,
      documents: [{ type: { id: tipoDoc }, number: s.documento }],
      contacts: contatos,
      addresses: e
        ? [
            {
              street: e.logradouro ?? '',
              district: e.bairro ?? '',
              number: Number.parseInt(e.numero ?? '', 10) || 0,
              complement: e.complemento ?? undefined,
              postalCode: e.cep ?? a.cepPernoite,
            },
          ]
        : [],
    },
    search: {
      segment: parametro(ctx, 'segmento', PADRAO.segmento),
      businessItem: {
        insurance: {
          period: { effectiveDate: d.inicioVigencia, expirationDate: d.fimVigencia },
          brokers: [
            {
              sucursalCode: exigirSegredo(ctx, 'SUCURSAL'),
              susepCode: exigirSegredo(ctx, 'SUSEP'),
              isMain: true,
              percentageCommission: d.comissao,
              percentageParticipation: 100,
            },
          ],
          autos: [
            {
              fipePercentage: parametro(ctx, 'percentualFipe', PADRAO.percentualFipe),
              isNewVehicle: a.zeroKm,
              circulationPostalCode: a.cepPernoite,
              overnightPostalCode: a.cepPernoite,
              insuranceRelationship: d.renovacao?.mesmaSeguradora
                ? { previousPolicy: { code: d.renovacao.numero, expirationDate: d.renovacao.fimVigencia } }
                : null,
              vehicle: {
                chassisCode: a.chassi ?? '',
                plateCode: a.placa ?? '',
                manufactureYear: a.anoFabricacao ?? a.anoModelo,
                model: {
                  id: modelo.id,
                  year: a.anoModelo,
                  fuelType: modelo.combustivel !== null ? { id: modelo.combustivel, description: modelo.combustivelDescricao ?? undefined } : undefined,
                },
              },
              drivers: [
                {
                  name: condutor.nome,
                  document: { type: { id: PADRAO.tipoDocumentoCpf }, number: condutor.cpf },
                  dateOfBirth: condutor.nascimento,
                  questionnaires: respostas(ctx, d, 'condutor'),
                },
              ],
              coverages: parametro(ctx, 'coberturas', PADRAO.coberturas),
              questionnaires: respostas(ctx, d, 'veiculo'),
            },
          ],
        },
      },
    },
  };
}

const valor = (v: unknown) => {
  const o = v as { amount?: unknown; value?: unknown } | null | undefined;
  return numero(o?.amount ?? o?.value ?? null);
};

interface OfertaHdi {
  id?: string;
  name?: string;
  description?: string;
  totalPrice?: unknown;
  items?: {
    code?: string;
    name?: string;
    insurance?: {
      quotationId?: string;
      total?: unknown;
      totalGrossPremium?: unknown;
      totalIof?: unknown;
      items?: { totalNetPremium?: unknown; deductibleValue?: unknown }[];
      installments?: { quantity?: number }[];
    };
    businessNotifications?: { code?: string; description?: string; type?: string };
  }[];
}

export function lerOfertasHdi(json: unknown): { ofertas: Oferta[]; protocolo: string | null; avisos: string[] } {
  const lista = ((json as { offers?: OfertaHdi[] } | null)?.offers ?? []) as OfertaHdi[];
  let protocolo: string | null = null;
  const avisos: string[] = [];
  const ofertas = lista.map((o, i): Oferta => {
    const item = o.items?.[0];
    const ins = item?.insurance;
    protocolo ??= ins?.quotationId ?? null;
    if (item?.businessNotifications?.description) avisos.push(item.businessNotifications.description);
    const total = valor(ins?.total) ?? valor(o.totalPrice);
    const iof = valor(ins?.totalIof);
    const liquido = valor(ins?.items?.[0]?.totalNetPremium) ?? (total !== null && iof !== null ? Math.round((total - iof) * 100) / 100 : null);
    const parcelas = (ins?.installments ?? []).map((p) => Number(p.quantity)).filter((n) => n > 0);
    return {
      codigo: String(o.id ?? item?.code ?? i + 1),
      nome: o.name ?? item?.name ?? o.description ?? `Oferta ${i + 1}`,
      premioTotal: total,
      premioLiquido: liquido,
      franquia: valor(ins?.items?.[0]?.deductibleValue),
      parcelasMax: parcelas.length ? Math.max(...parcelas) : null,
    };
  });
  return { ofertas, protocolo, avisos };
}

export const hdi: Cotador = {
  codigo: 'hdi_cotacao',
  ramos: ['auto'],
  segredos: SEGREDOS,

  async cotar(ctx, d): Promise<ResultadoCotacao> {
    if (!d.auto) throw new ErroCotador('Preencha a aba Veículo e perfil antes de calcular.');
    if (d.comissao === null) throw new ErroCotador('Informe a comissão % da HDI antes de calcular (vai no cálculo).');
    const modelo = await modeloVeiculo(ctx, d);
    const r = await chamar(ctx, 'POST', '/marketplace/offer/v1/offers', corpoOfertas(ctx, d, modelo), { etapa: 'cotacao', cotacaoId: d.cotacaoId });
    if (r.status >= 400) throw new ErroCotador(mensagemErro(r.json, r.texto, r.status), r.status === 422 ? 'recusada' : 'erro');
    const { ofertas, protocolo, avisos } = lerOfertasHdi(r.json);
    const comPreco = ofertas.filter((o) => o.premioTotal !== null);
    if (!comPreco.length)
      return { situacao: 'recusada', protocolo, mensagem: avisos.join('; ') || 'A HDI não devolveu oferta com preço.', ofertas, escolhida: null };
    const preferida = parametro(ctx, 'ofertaPreferida', PADRAO.ofertaPreferida).toLowerCase();
    const escolhida = comPreco.find((o) => o.nome.toLowerCase().includes(preferida)) ?? [...comPreco].sort((x, y) => x.premioTotal! - y.premioTotal!)[0];
    return { situacao: 'cotada', protocolo, mensagem: avisos.join('; ') || null, ofertas, escolhida: escolhida.codigo };
  },

  async testar(ctx) {
    await token(ctx, true);
    return 'Autenticação na HDI OK (token gerado).';
  },
};
