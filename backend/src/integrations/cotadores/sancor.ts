import { exigirSegredo, numero, parametro, requisitar, urlBase } from './http';
import { ErroCotador, type ContextoCotador, type Cotador, type DadosCotacao, type Oferta, type ResultadoCotacao } from './tipos';

/**
 * Sancor Seguros — Residencial Flexível, REST/JSON (https://docs.sancorsegurosbrasil.com.br, lido em
 * 24/11/2026). A Sancor NÃO publica API de cotação Auto; Residencial é o produto com cotação REST.
 * (Também há Empresarial, Vida Individual, Riscos Diversos e Rural, em outro padrão — "i4pro".)
 *
 * Autenticação: só o cabeçalho x-api-key (sem token, não expira). Fluxo, para cada oferta (produto):
 *   GET  /residential/coverages/{userId}/{offerId}   coberturas/assistências (obrigatórias, básicas, padrão)
 *   GET  /residential/questionnaire/{offerId}        perguntas e respostas possíveis
 *   POST /residential/quotes/{userId}/{offerId}      → prêmio (premium) e planos de pagamento
 * userId = código SUSEP da corretora (ou o código que a Sancor informar no cadastro do corretor).
 * offerId = produto residencial: 127, 149 ou 275 (a Sancor não diz o nome de cada um na documentação).
 *
 * .env: SANCOR_API_KEY, SANCOR_USER_ID.
 *
 * Local de risco = endereço principal do cliente (o sistema ainda não tem aba "dados do imóvel").
 * Valor da cobertura básica = "Imp. segurada" digitada na linha da Sancor (senão, o padrão da Sancor).
 *
 * A confirmar na homologação (integracao.configuracao, sem publicar código):
 *  - "ofertas": quais produtos cotar (padrão [127, 149, 275]) e "nomesOfertas" {"127": "nome"};
 *  - "respostas": {questionId: answerId}; sem isso vai a 1ª resposta de cada pergunta (avisa na tela);
 *  - "coberturas": [{id, value}] para fixar coberturas/valores;
 *  - "dominios": {buildingTypeId, residenceTypeId, occupationTypeId, locationTypeId};
 *  - "generos": {"M": {"id": ?, "name": "MASCULINO"}, "F": {...}}.
 */

const OFERTAS_PADRAO = [127, 149, 275];

const ESTADO_CIVIL: Record<string, string> = {
  solteiro: 'SOLTEIRO',
  casado: 'CASADO',
  uniao_estavel: 'UNIAO_ESTAVEL',
  divorciado: 'DIVORCIADO',
  separado: 'SEPARADO',
  viuvo: 'VIUVO',
};

interface CoberturaSancor {
  code: number;
  name: string;
  defaultValue: number;
  maxValue: number;
  minValue: number;
  required: boolean;
  isAssistance: boolean;
  isBasic: boolean;
}

interface PerguntaSancor {
  id: number;
  name: string;
  answer: { id: number; name: string }[];
}

interface CotacaoSancor {
  offerId: number;
  quoteNumber: number;
  proposalNumber?: number;
  premium: number;
  brokerage?: number;
  paymentPlans?: { id: number; type: string; firstInstallment: number; nextInstallments: number; totalPrizeValue: number }[];
}

const cabecalhos = (ctx: ContextoCotador) => ({ 'x-api-key': exigirSegredo(ctx, 'API_KEY'), 'Content-Type': 'application/json', accept: 'application/json' });

function erroSancor(json: unknown, texto: string, status: number) {
  const e = (json as { error?: string; message?: string } | null)?.error ?? (json as { message?: string } | null)?.message ?? texto.slice(0, 200);
  return `Sancor respondeu ${status}${e ? `: ${e}` : ''}`;
}

async function get<T>(ctx: ContextoCotador, caminho: string, etapa: string): Promise<T> {
  const r = await requisitar(ctx, { metodo: 'GET', url: `${urlBase(ctx)}${caminho}`, headers: cabecalhos(ctx), logExtra: { etapa } });
  if (r.status === 401 || r.status === 403) throw new ErroCotador('A Sancor recusou a SANCOR_API_KEY (401/403).');
  if (r.status >= 400) throw new ErroCotador(erroSancor(r.json, r.texto, r.status));
  return r.json as T;
}

/** Coberturas da oferta: as fixadas em configuração ou as obrigatórias + básicas (a básica leva a IS digitada). */
function coberturas(ctx: ContextoCotador, lista: CoberturaSancor[], is: number | null) {
  const fixas = parametro<{ id: number; value: number }[] | null>(ctx, 'coberturas', null);
  if (fixas?.length) return fixas;
  let usouIs = false;
  return lista
    .filter((c) => c.required || c.isBasic)
    .map((c) => {
      let valor = c.defaultValue;
      if (is !== null && c.isBasic && !c.isAssistance && !usouIs) {
        valor = Math.min(Math.max(is, c.minValue || 0), c.maxValue || is);
        usouIs = true;
      }
      return { id: c.code, value: valor, name: c.name, isAssistance: c.isAssistance };
    });
}

function respostas(ctx: ContextoCotador, perguntas: PerguntaSancor[]) {
  const fixas = parametro<Record<string, number | string>>(ctx, 'respostas', {});
  let padrao = 0;
  const question = perguntas
    .filter((p) => p.answer?.length)
    .map((p) => {
      const r = fixas[String(p.id)];
      if (r === undefined) padrao++;
      return { questionId: p.id, answerId: Number(r ?? p.answer[0].id) };
    });
  return { question, padrao };
}

/** Cotações devolvidas: prêmio = "premium"; total = o menor "totalPrizeValue" dos planos de pagamento. */
export function lerCotacoesSancor(json: unknown, nomes: Record<string, string>): { oferta: Oferta; numero: string | null }[] {
  const lista = (Array.isArray(json) ? json : json ? [json] : []) as CotacaoSancor[];
  return lista.map((c) => {
    const totais = (c.paymentPlans ?? []).map((p) => numero(p.totalPrizeValue)).filter((v): v is number => v !== null);
    return {
      numero: c.quoteNumber ? String(c.quoteNumber) : null,
      oferta: {
        codigo: String(c.offerId),
        nome: nomes[String(c.offerId)] ?? `Residencial Sancor (produto ${c.offerId})`,
        premioLiquido: numero(c.premium),
        premioTotal: totais.length ? Math.min(...totais) : numero(c.premium),
        franquia: null,
        parcelasMax: null,
      },
    };
  });
}

export const sancor: Cotador = {
  codigo: 'sancor_cotacao',
  ramos: ['residencial'],
  segredos: ['API_KEY', 'USER_ID'],

  async cotar(ctx, d: DadosCotacao): Promise<ResultadoCotacao> {
    const s = d.segurado;
    const e = s.endereco;
    if (!e?.cep || !e.logradouro || !e.cidade || !e.uf) throw new ErroCotador('Cadastre o endereço do cliente (é o local de risco da cotação residencial).');
    if (d.comissao === null) throw new ErroCotador('Informe a comissão % da Sancor antes de calcular (vai no cálculo).');
    if (s.tipo === 'PF' && !s.estadoCivil) throw new ErroCotador('A Sancor exige o estado civil do cliente (cadastro do cliente).');
    const userId = encodeURIComponent(exigirSegredo(ctx, 'USER_ID'));
    const generos = parametro<Record<string, { id?: number; name?: string }>>(ctx, 'generos', { M: { name: 'MASCULINO' }, F: { name: 'FEMININO' } });
    const dominios = parametro<Record<string, number>>(ctx, 'dominios', {});
    const nomes = parametro<Record<string, string>>(ctx, 'nomesOfertas', {});
    const ids = parametro<number[]>(ctx, 'ofertas', OFERTAS_PADRAO);

    const ofertas: Oferta[] = [];
    const avisos: string[] = [];
    let protocolo: string | null = null;
    let respostaPadrao = false;
    for (const offerId of ids) {
      try {
        const cobs = await get<CoberturaSancor[]>(ctx, `/residential/coverages/${userId}/${offerId}`, 'coberturas');
        const quest = await get<{ questions?: PerguntaSancor[] }>(ctx, `/residential/questionnaire/${offerId}`, 'questionario');
        const { question, padrao } = respostas(ctx, quest?.questions ?? []);
        if (padrao) respostaPadrao = true;
        const corpo = {
          ...(s.tipo === 'PJ'
            ? { company: { name: s.nome, cnpj: s.documento } }
            : {
                person: {
                  name: s.nome,
                  cpf: s.documento,
                  birthDate: s.nascimento ?? undefined,
                  isPoliticallyExposed: false,
                  gender: s.sexo ? generos[s.sexo] : undefined,
                  maritalStatus: { name: ESTADO_CIVIL[s.estadoCivil ?? ''] ?? 'NAO_INFORMADO' },
                },
              }),
          riskAddress: {
            zipcode: e.cep,
            city: e.cidade,
            street: e.logradouro,
            number: e.numero ?? 'S/N',
            complement: e.complemento ?? undefined,
            district: e.bairro ?? undefined,
            state: e.uf,
            country: 'BRASIL',
          },
          coverages: coberturas(ctx, cobs ?? [], d.importanciaSegurada),
          questionnaire: { question },
          ...dominios,
          brokerageRate: d.comissao,
          startDate: d.inicioVigencia,
          endDate: d.fimVigencia,
        };
        const r = await requisitar(ctx, {
          metodo: 'POST',
          url: `${urlBase(ctx)}/residential/quotes/${userId}/${offerId}`,
          headers: cabecalhos(ctx),
          corpo: JSON.stringify(corpo),
          logExtra: { etapa: 'cotacao', offerId, cotacaoId: d.cotacaoId },
        });
        if (r.status >= 400) {
          avisos.push(`produto ${offerId}: ${erroSancor(r.json, r.texto, r.status)}`);
          continue;
        }
        for (const { oferta, numero: nr } of lerCotacoesSancor(r.json, nomes)) {
          protocolo ??= nr;
          ofertas.push(oferta);
        }
      } catch (err) {
        if (err instanceof ErroCotador && /SANCOR_|recusou/.test(err.message)) throw err;
        avisos.push(`produto ${offerId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (respostaPadrao) avisos.push('questionário respondido com as respostas padrão (configurar as respostas da Sancor)');
    const comPreco = ofertas.filter((o) => o.premioTotal !== null);
    if (!comPreco.length)
      return {
        situacao: avisos.length ? 'erro' : 'recusada',
        protocolo,
        mensagem: avisos.join('; ') || 'A Sancor não devolveu cotação.',
        ofertas,
        escolhida: null,
      };
    const preferida = String(parametro(ctx, 'ofertaPreferida', ''));
    const escolhida = comPreco.find((o) => o.codigo === preferida) ?? [...comPreco].sort((x, y) => x.premioTotal! - y.premioTotal!)[0];
    return { situacao: 'cotada', protocolo, mensagem: avisos.join('; ') || null, ofertas, escolhida: escolhida.codigo };
  },

  async testar(ctx) {
    const lista = await get<CoberturaSancor[]>(
      ctx,
      `/residential/coverages/${encodeURIComponent(exigirSegredo(ctx, 'USER_ID'))}/${OFERTAS_PADRAO[0]}`,
      'teste',
    );
    return `Acesso à Sancor OK (${Array.isArray(lista) ? lista.length : 0} coberturas no produto ${OFERTAS_PADRAO[0]}).`;
  },
};
