import { exigirSegredo, numero, parametro, requisitar, urlBase } from './http';
import { ErroCotador, type ContextoCotador, type Cotador, type DadosCotacao, type Oferta, type ResultadoCotacao } from './tipos';

/**
 * Suhai — SOAP/XML (https://suhai.atlassian.net/wiki/spaces/SUHAPI, "Realizar Cotação (Novo)",
 * lido em 24/11/2026). Produtos: roubo/furto, perda total, RCF e compreensiva para carro, moto e caminhão.
 *
 * Fluxo: ConsultaVeiculos (FIPE Suhai: marca/modelo EXATAMENTE como a Suhai cadastra)
 *      → IncluirCotacaoSuhai (uma chamada devolve o prêmio de todas as coberturas — "Bloco 2").
 *
 * .env: SUHAI_LOGIN e SUHAI_SENHA = os mesmos do Cotador Suhai (login ligado à corretora).
 * A Suhai libera o acesso por IP FIXO: informar a eles o IP de onde o servidor sai.
 * URL base (Configurações › Integrações) = endereço do WebService que a Suhai passar.
 *
 * A confirmar com a Suhai/WSDL (ajustável em integracao.configuracao, sem publicar código):
 *  - "soapActionCotacao" / "soapActionVeiculos" (padrão: namespace + nome da operação);
 *  - "urlVeiculos" se a consulta FIPE ficar em outro endereço;
 *  - "cdCobertura" levada para a tabela (padrão 10111 = Compreensiva + assistência 200 km);
 *  - "classeBonus" (o sistema ainda não guarda a classe de bônus; padrão 0), RCF, assistência.
 */

const NS = 'suhaiseguradoracotacao.com.br:5155';

const PADRAO = {
  soapActionCotacao: `${NS}/IncluirCotacaoSuhai`,
  soapActionVeiculos: `${NS}/ConsultaVeiculos`,
  cdCobertura: '10111',
  classeBonus: '0',
  planoAssistencia: '1',
  planoPerdaParcial: '1',
  danosMateriais: '100000.00',
  danosCorporais: '100000.00',
  danosMorais: '10000.00',
  /** pergunta 3 (vai à escola/faculdade?) — o sistema não pergunta: 1 = não utiliza */
  pergunta3: '1',
  /** sem garagem informada: 4 = não guarda */
  pergunta1SemInformacao: '4',
};

/** % de comissão → tabela Suhai (Detalhamento da Tag tabelaComissao). */
const TABELA_COMISSAO: Record<number, string> = {
  10: 'tab 1',
  11: 'tab 21',
  12: 'tab 22',
  13: 'tab 2',
  14: 'tab 23',
  15: 'tab 3',
  16: 'tab 24',
  17: 'tab 4',
  18: 'tab 25',
  19: 'tab 26',
  20: 'tab 5',
  21: 'tab 27',
  22: 'tab 6',
  23: 'tab 28',
  24: 'tab 29',
  25: 'tab 7',
  26: 'tab 30',
  27: 'tab 8',
  28: 'tab 31',
  29: 'tab 32',
  30: 'tab 9',
  31: 'tab 33',
  32: 'tab 34',
  33: 'tab 10',
  34: 'tab 35',
  35: 'tab 36',
  36: 'tab 11',
};

export function tabelaComissao(pct: number): string {
  const inteiro = Math.floor(pct);
  const t = TABELA_COMISSAO[inteiro];
  if (!t) throw new ErroCotador(`A Suhai trabalha com comissão de 10% a 36% (informado ${pct}%).`);
  return t;
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function envelope(operacao: string, elemento: string, campos: [string, unknown][]): string {
  const corpo = campos.map(([k, v]) => `<suh:${k}>${esc(v)}</suh:${k}>`).join('');
  return `<?xml version="1.0" encoding="utf-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:suh="${NS}"><soapenv:Header/><soapenv:Body><suh:${operacao}><suh:${elemento}>${corpo}</suh:${elemento}></suh:${operacao}></soapenv:Body></soapenv:Envelope>`;
}

const desesc = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** Conteúdo da 1ª tag (ignora prefixo de namespace). */
function tag(xml: string, nome: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nome}>`).exec(xml);
  return m ? desesc(m[1].trim()) : null;
}

function atributos(abertura: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of abertura.matchAll(/([\w:-]+)="([^"]*)"/g)) out[m[1]] = desesc(m[2]);
  return out;
}

async function soap(ctx: ContextoCotador, url: string, acao: string, xml: string, logExtra: Record<string, unknown>) {
  const r = await requisitar(ctx, {
    metodo: 'POST',
    url,
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${acao}"`, accept: 'text/xml' },
    corpo: xml,
    logExtra,
  });
  const falha = tag(r.texto, 'faultstring');
  if (falha) throw new ErroCotador(`Suhai: ${falha}`);
  if (r.status >= 400)
    throw new ErroCotador(
      `Suhai respondeu ${r.status}${
        r.texto
          ? `: ${r.texto
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 200)}`
          : ''
      }`,
    );
  return r.texto;
}

const CATEGORIA: Record<string, number> = { carros: 1, motos: 2, caminhoes: 3 };
const cacheVeiculos = new Map<string, { ate: number; lista: { marca: string; modelo: string }[] }>();

/** Marca/modelo como a Suhai cadastra (pode haver mais de um modelo por FIPE: escolhe o mais parecido). */
async function veiculoSuhai(ctx: ContextoCotador, d: DadosCotacao) {
  const a = d.auto!;
  if (!a.fipeCodigo) throw new ErroCotador('Informe o código FIPE do veículo (a Suhai valida marca e modelo pela FIPE).');
  const categoria = CATEGORIA[a.fipeTipo] ?? 1;
  const chave = `${ctx.integ.id}:${a.fipeCodigo}:${categoria}`;
  let lista = cacheVeiculos.get(chave)?.ate! > Date.now() ? cacheVeiculos.get(chave)!.lista : null;
  if (!lista) {
    const xml = envelope('ConsultaVeiculos', 'parametro', [
      ['login', exigirSegredo(ctx, 'LOGIN')],
      ['senha', exigirSegredo(ctx, 'SENHA')],
      ['cod_fipe', a.fipeCodigo],
      ['cod_categoria_suhai', categoria],
    ]);
    const url = parametro(ctx, 'urlVeiculos', '') || urlBase(ctx);
    const texto = await soap(ctx, url, parametro(ctx, 'soapActionVeiculos', PADRAO.soapActionVeiculos), xml, { etapa: 'veiculo' });
    lista = [...texto.matchAll(/<(?:[\w-]+:)?TabelaFipe>([\s\S]*?)<\/(?:[\w-]+:)?TabelaFipe>/g)].map((m) => ({
      marca: tag(m[1], 'marca') ?? '',
      modelo: tag(m[1], 'modelo') ?? '',
    }));
    cacheVeiculos.set(chave, { ate: Date.now() + 24 * 3_600_000, lista });
  }
  if (!lista.length) throw new ErroCotador(`A Suhai não tem o veículo FIPE ${a.fipeCodigo} na tabela dela.`, 'recusada');
  const palavras = new Set(
    (a.modelo ?? '')
      .toLowerCase()
      .split(/[^a-z0-9.]+/)
      .filter(Boolean),
  );
  const nota = (m: string) =>
    m
      .toLowerCase()
      .split(/[^a-z0-9.]+/)
      .filter((p) => palavras.has(p)).length;
  return [...lista].sort((x, y) => nota(y.modelo) - nota(x.modelo))[0];
}

const sexo = (s: 'M' | 'F' | null, pj: boolean) => (pj ? '3' : s === 'F' ? '1' : s === 'M' ? '2' : '');
const estadoCivil = (e: string | null, pj: boolean) => (pj || !e ? '' : e === 'casado' || e === 'uniao_estavel' ? '1' : e === 'solteiro' ? '2' : '3');
const telefone = (n: string | null) => (n && n.length >= 10 ? { ddd: n.slice(0, 2), num: n.slice(2) } : { ddd: '', num: '' });

export function corpoCotacaoSuhai(ctx: ContextoCotador, d: DadosCotacao, veiculo: { marca: string; modelo: string }): string {
  const s = d.segurado;
  const a = d.auto!;
  const pj = s.tipo === 'PJ';
  const c = a.condutor;
  if (!a.cepPernoite) throw new ErroCotador('Informe o CEP de pernoite (aba Veículo e perfil).');
  if (!pj && (!s.nascimento || !s.sexo || !s.estadoCivil))
    throw new ErroCotador('A Suhai exige nascimento, sexo e estado civil do segurado (cadastro do cliente).');
  if (!c?.cpf || !c.nascimento || !c.sexo || !c.estadoCivil) throw new ErroCotador('A Suhai exige CPF, nascimento, sexo e estado civil do condutor principal.');
  const tipoContratacao = !d.renovacao ? '1' : d.renovacao.mesmaSeguradora ? '2' : '3';
  const cel = telefone(s.celular);
  const fixo = telefone(s.telefone);
  const pergunta1 = a.garagemCasa === 'sim' ? '1' : a.garagemCasa === 'nao' ? '4' : parametro(ctx, 'pergunta1SemInformacao', PADRAO.pergunta1SemInformacao);
  const pergunta2 = a.garagemTrabalho === 'nao_usa' ? '1' : a.garagemTrabalho === 'sim' ? '2' : a.garagemTrabalho === 'nao' ? '3' : '1';
  const caminhao = a.fipeTipo === 'caminhoes';
  // Uso: particular (1) + tipo 1 (locomoção) / comercial = particular + 2 (atividade profissional) / aplicativo = 19
  const utilizacaoDut = a.uso === 'aplicativo' ? '19' : '1';
  const tipoUtilizacao = utilizacaoDut === '1' ? (a.uso === 'comercial' ? '2' : '1') : '';

  return envelope('IncluirCotacaoSuhai', 'cotacao', [
    ['login', exigirSegredo(ctx, 'LOGIN')],
    ['senha', exigirSegredo(ctx, 'SENHA')],
    ['protocolo', ''],
    ['proposta', ''],
    ['cpfCnpj', s.documento],
    ['nome', s.nome],
    ['nome_social', ''],
    ['dtNascimento', pj ? '' : s.nascimento],
    ['sexo', sexo(s.sexo, pj)],
    ['estadoCivil', estadoCivil(s.estadoCivil, pj)],
    ['cepPernoite', a.cepPernoite],
    ['marca', veiculo.marca],
    ['modelo', veiculo.modelo],
    ['codFipe', a.fipeCodigo],
    ['anoModelo', a.anoModelo],
    ['anoFabricacao', a.anoFabricacao ?? a.anoModelo],
    ['zeroKm', a.zeroKm ? 'S' : 'N'],
    ['placa', a.zeroKm && !a.placa ? 'YYY9999' : (a.placa ?? '')],
    ['chassi', a.chassi ?? ''],
    ['utilizacaoDut', utilizacaoDut],
    ['tipoUtilizacao', tipoUtilizacao],
    ['possuiOutroVeic', ''],
    ['tipoContratacao', tipoContratacao],
    ['tabelaComissao', tabelaComissao(d.comissao!)],
    ['classeBonus', parametro(ctx, 'classeBonus', PADRAO.classeBonus)],
    ['cpfCnpjPrincipalCondutor', c.cpf],
    ['nomePrincipalCondutor', c.nome],
    ['dtNascimentoPrincipalCondutor', c.nascimento],
    ['sexoPrincipalCondutor', sexo(c.sexo, false)],
    ['estadoCivilPrincipalCondutor', estadoCivil(c.estadoCivil, false)],
    ['pergunta1', caminhao ? '' : pergunta1],
    ['pergunta2', caminhao ? '' : pergunta2],
    ['pergunta3', caminhao ? '' : parametro(ctx, 'pergunta3', PADRAO.pergunta3)],
    ['pergunta4', caminhao ? (a.garagemCasa === 'sim' ? '1' : '2') : ''],
    ['vlr_desconto', '0'],
    ['cdCobertura', parametro(ctx, 'cdCobertura', PADRAO.cdCobertura)],
    ['nro_apolice_ant', tipoContratacao === '2' ? (d.renovacao?.numero ?? '').replace(/\D/g, '') : ''],
    ['vlr_DanosMateriais', parametro(ctx, 'danosMateriais', PADRAO.danosMateriais)],
    ['vlr_DanosCorporais', parametro(ctx, 'danosCorporais', PADRAO.danosCorporais)],
    ['vlr_DanosMorais', parametro(ctx, 'danosMorais', PADRAO.danosMorais)],
    ['cdWorksite', ''],
    ['fator_FipeAjuste', ''],
    ['planoAssistencia', parametro(ctx, 'planoAssistencia', PADRAO.planoAssistencia)],
    ['planoPerdaParcial', parametro(ctx, 'planoPerdaParcial', PADRAO.planoPerdaParcial)],
    ['ddd_cel', cel.ddd],
    ['num_cel', cel.num],
    ['ddd_res', fixo.ddd],
    ['num_res', fixo.num],
    ['email', s.email ?? ''],
  ]);
}

/** Lê o retorno: Bloco 1 (protocolo, mensagem) e Bloco 2 (todas as coberturas com parcelamento). */
export function lerRetornoSuhai(xml: string): {
  codigo: string | null;
  texto: string | null;
  protocolo: string | null;
  franquia: number | null;
  ofertas: Oferta[];
} {
  const franquiaAttr = /<(?:[\w-]+:)?Franquia\s([^>]*)\/?>/.exec(xml);
  const franquia = franquiaAttr ? numero(atributos(franquiaAttr[1]).valorFranquia) : null;
  const ofertas: Oferta[] = [];
  for (const m of xml.matchAll(/<(?:[\w-]+:)?Cobertura\s([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?Cobertura>/g)) {
    const at = atributos(m[1]);
    const parcelas = [...m[2].matchAll(/<(?:[\w-]+:)?Parcela\s([^>]*)>/g)].map((p) => atributos(p[1]));
    const avista = parcelas.find((p) => p.quantidade === '1');
    const qtds = parcelas.map((p) => Number(p.quantidade)).filter((n) => n > 0);
    ofertas.push({
      codigo: at.id ?? '',
      nome: at.nome ?? `Cobertura ${at.id ?? ''}`,
      premioLiquido: numero(at.premioLiquido),
      premioTotal: numero(avista?.valorTotal),
      franquia,
      parcelasMax: qtds.length ? Math.max(...qtds) : null,
    });
  }
  return { codigo: tag(xml, 'codMsgRet'), texto: tag(xml, 'textoMsgRet'), protocolo: tag(xml, 'protocolo'), franquia, ofertas };
}

export const suhai: Cotador = {
  codigo: 'suhai_cotacao',
  ramos: ['auto', 'caminhão'],
  segredos: ['LOGIN', 'SENHA'],

  async cotar(ctx, d): Promise<ResultadoCotacao> {
    if (!d.auto) throw new ErroCotador('Preencha a aba Veículo e perfil antes de calcular.');
    if (d.comissao === null) throw new ErroCotador('Informe a comissão % da Suhai antes de calcular (define a tabela de comissão).');
    const veiculo = await veiculoSuhai(ctx, d);
    const xml = corpoCotacaoSuhai(ctx, d, veiculo);
    const texto = await soap(ctx, urlBase(ctx), parametro(ctx, 'soapActionCotacao', PADRAO.soapActionCotacao), xml, {
      etapa: 'cotacao',
      cotacaoId: d.cotacaoId,
    });
    const r = lerRetornoSuhai(texto);
    if (r.codigo && Number(r.codigo) !== 1)
      return { situacao: 'recusada', protocolo: r.protocolo, mensagem: `Suhai: ${r.texto ?? `código ${r.codigo}`}`, ofertas: r.ofertas, escolhida: null };
    const comPreco = r.ofertas.filter((o) => o.premioTotal !== null);
    if (!comPreco.length)
      return {
        situacao: 'recusada',
        protocolo: r.protocolo,
        mensagem: r.texto ?? 'A Suhai não devolveu cobertura com preço.',
        ofertas: r.ofertas,
        escolhida: null,
      };
    const preferida = String(parametro(ctx, 'cdCobertura', PADRAO.cdCobertura));
    const escolhida = comPreco.find((o) => o.codigo === preferida) ?? [...comPreco].sort((x, y) => x.premioTotal! - y.premioTotal!)[0];
    const aviso = escolhida.codigo !== preferida ? `A cobertura ${preferida} não veio; usada "${escolhida.nome}".` : null;
    return { situacao: 'cotada', protocolo: r.protocolo, mensagem: aviso, ofertas: r.ofertas, escolhida: escolhida.codigo };
  },
};
