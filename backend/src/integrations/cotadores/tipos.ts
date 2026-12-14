/**
 * Cotação integrada com as seguradoras (usuário, 24/11/2026).
 *
 * Cada seguradora tem um "cotador" (adaptador) que conhece a API dela. O resto do sistema só
 * fala com a interface abaixo: monta os DadosCotacao a partir da cotação (dados.ts), chama
 * `cotar` e grava o resultado em app.cotacao_seguradora (calcular.ts).
 *
 * Onde fica cada coisa:
 *  - URL base, liga/desliga, tempo limite: Configurações › Integrações (integracao.integracao).
 *  - Segredos (client id/secret, chave, login/senha): .env, com o prefixo de `variavel_ambiente`
 *    (ex.: HDI → HDI_CLIENT_ID). Nunca no banco, nunca no log.
 *  - Parâmetros sem segredo (coberturas, questionário, oferta preferida): padrões no código de
 *    cada cotador; integracao.configuracao (jsonb) sobrepõe sem precisar publicar código.
 */

export interface DadosPessoa {
  nome: string;
  /** só dígitos */
  documento: string;
  tipo: 'PF' | 'PJ';
  nascimento: string | null; // yyyy-mm-dd
  sexo: 'M' | 'F' | null;
  /** solteiro, casado, uniao_estavel, divorciado, separado, viuvo */
  estadoCivil: string | null;
  email: string | null;
  /** só dígitos com DDD */
  celular: string | null;
  telefone: string | null;
  endereco: {
    cep: string | null;
    logradouro: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
  } | null;
}

export interface DadosAuto {
  placa: string | null;
  chassi: string | null;
  fipeTipo: 'carros' | 'motos' | 'caminhoes';
  /** formato 999999-9 */
  fipeCodigo: string | null;
  fipeValor: number | null;
  marca: string | null;
  modelo: string | null;
  anoFabricacao: number | null;
  anoModelo: number | null;
  combustivel: string | null;
  zeroKm: boolean;
  blindado: boolean;
  kitGas: boolean;
  cepPernoite: string | null;
  /** particular / aplicativo / comercial */
  uso: string;
  /** condutor principal (o próprio segurado quando condutor_e_segurado) */
  condutor: {
    nome: string;
    cpf: string | null;
    nascimento: string | null;
    sexo: 'M' | 'F' | null;
    estadoCivil: string | null;
  } | null;
  /** sim / nao */
  garagemCasa: string | null;
  /** sim / nao / nao_usa */
  garagemTrabalho: string | null;
  jovemCondutor: boolean | null;
  /** Outros condutores além do principal (24/11/2026), ex.: o de 18 a 25 anos que mora com o segurado. */
  condutoresAdicionais: {
    nome: string;
    cpf: string | null;
    nascimento: string | null;
    sexo: 'M' | 'F' | null;
    estadoCivil: string | null;
    /** filho / conjuge / pai_mae / irmao / outro */
    relacao: string | null;
  }[];
}

export interface DadosCotacao {
  cotacaoId: number;
  ramo: string;
  /** Seguro novo / Renovação / ... (nome do tipo de seguro) */
  tipoSeguro: string;
  renovacao: {
    /** a apólice atual é desta mesma seguradora? (renovação "da casa" × congênere) */
    mesmaSeguradora: boolean;
    seguradora: string;
    numero: string;
    fimVigencia: string; // yyyy-mm-dd
  } | null;
  inicioVigencia: string; // yyyy-mm-dd
  fimVigencia: string; // yyyy-mm-dd
  segurado: DadosPessoa;
  auto: DadosAuto | null;
  /** % de comissão que o produtor declarou para ESTA seguradora (vai no cálculo) */
  comissao: number | null;
  /** importância segurada digitada na linha desta seguradora (ramos sem veículo) */
  importanciaSegurada: number | null;
}

export interface Oferta {
  /** código da oferta/cobertura na seguradora */
  codigo: string;
  nome: string;
  premioTotal: number | null;
  premioLiquido: number | null;
  franquia: number | null;
  /** maior número de parcelas oferecido */
  parcelasMax: number | null;
}

export interface ResultadoCotacao {
  situacao: 'cotada' | 'recusada' | 'erro';
  /** número da cotação/protocolo na seguradora (para recalcular/efetivar depois) */
  protocolo: string | null;
  /** texto para o usuário (erro, motivo da recusa, aviso da seguradora) */
  mensagem: string | null;
  ofertas: Oferta[];
  /** código da oferta levada para a tabela de valores */
  escolhida: string | null;
}

/** Integração (linha de integracao.integracao) que o cotador recebe. */
export interface IntegracaoCotador {
  id: number;
  codigo: string;
  nome: string;
  base_url: string | null;
  timeout_ms: number;
  variavel_ambiente: string | null;
  configuracao: Record<string, unknown>;
}

export interface ContextoCotador {
  integ: IntegracaoCotador;
  usuarioId: string | null;
}

export interface Cotador {
  /** integracao.codigo */
  codigo: string;
  /** ramos que o cotador sabe calcular (nome do ramo, minúsculo) */
  ramos: string[];
  /** variáveis do .env (sem o prefixo) que precisam estar preenchidas */
  segredos: string[];
  /** a API de cotação ainda não foi liberada/documentada: responde com aviso, sem chamar nada */
  pendente?: string;
  cotar(ctx: ContextoCotador, dados: DadosCotacao): Promise<ResultadoCotacao>;
  /** confere credenciais/URL sem cotar (ex.: pede um token) */
  testar?(ctx: ContextoCotador): Promise<string>;
}

/** Erro "esperado" (dado faltando, credencial ausente, seguradora respondeu erro): vira mensagem na tela. */
export class ErroCotador extends Error {
  constructor(
    mensagem: string,
    public situacao: 'erro' | 'recusada' = 'erro',
  ) {
    super(mensagem);
  }
}
