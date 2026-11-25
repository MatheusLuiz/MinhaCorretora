'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import { CotacaoDetalhe } from '@/components/cotacoes/CotacaoDetalhe';
import { Icone, type NomeIcone } from '@/components/Icone';
import { Modal } from '@/components/Modal';
import { DestaqueCliente, OcorrenciasCliente, type Marcacoes } from '@/components/clientes/OcorrenciasCliente';
import {
  AbaApolices,
  AbaAtendimento,
  AbaFinanceiro,
  SecaoSinistros,
  filtrosDeApolice,
  useFinanceiroCliente,
  type Ficha,
} from '@/components/clientes/FichaCliente';
import { DetalheApolice, SecaoPendentes, pendentesDoCliente } from '@/components/clientes/DetalheApolice';
import { usePermissaoTela } from '@/lib/permissoes-cliente';
import { api, mensagemDeErro } from '@/lib/api-cliente';

/**
 * Modal de cadastro de cliente (Clientes › Novo cliente).
 *
 * Fluxo: o CPF/CNPJ vem primeiro — ao completar, o sistema diz se já é
 * cliente e consulta o documento (CNPJ preenche razão social, contato e
 * endereço). O CEP preenche o endereço pela base ou pela API, conforme a
 * variável de controle; se não achar, estado/município/rua são digitados.
 * Com `clienteId` a mesma modal edita (documento fica travado).
 *
 * Abas em passo a passo (usuário, 06/11/2026): Identificação › Contato ›
 * Endereço › Cotação (abre uma cotação por ramo, do usuário logado). "Próximo" só avança com a aba atual válida; clicar numa
 * aba à frente valida as do caminho. Na edição, Salvar fica em todas as abas.
 *
 * Layout (usuário, 09/11/2026): abas divididas em seções; o responsável da PJ
 * fica em Contato; Endereço mostra "como vai ficar"; Ramos tem busca (sem
 * acento, nome ou descrição), filtro "Marcados" e tags para desmarcar. Enter
 * na busca não avança a etapa: com um único resultado, marca/desmarca ele.
 *
 * Usuário, 09/11/2026: os ramos só aparecem na aba Cotação (não há mais aba
 * Ramos). A aba Endereço fica só com o CEP validando rua, bairro e cidade: está
 * cotando, não precisa do número do imóvel. Número e complemento saíram da
 * TELA, mas continuam no banco (o que já estava gravado é mantido ao salvar).
 *
 * Modo cotação (usuário, 09/11/2026: "quando abre a tela de cotação ele deve
 * pesquisar os dados do cliente como se fosse um cadastro"): é a "+ Nova
 * cotação" da tela Cotações. Mesmas abas — Identificação › Contato ›
 * Endereço › Ramos a cotar. O CPF/CNPJ vem primeiro: cliente já cadastrado
 * tem os dados CARREGADOS (confere/corrige contato e endereço e segue);
 * cliente novo é consultado e cadastrado como no Novo cliente. Exige ao menos
 * uma cotação aberta e, ao salvar, segue para a cotação (valores).
 *
 * Valores (usuário, 09/11/2026): salvar com cotação nova abre a tela de
 * valores de cada seguradora, com as 3 melhores (ValoresCotacao). As
 * cotações em andamento também têm o botão "Valores" na aba Cotação.
 */

interface Opcoes {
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
 * que está efetivando. Regra do grupo em backend/src/lib/grupo-cotacao.ts.
 */
interface NovaCotacao {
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
const cotacaoVazia = (produtor: string | null): NovaCotacao => ({
  tipoSeguroId: '',
  ramoId: '',
  grupoId: '',
  localId: '',
  produtor: produtor ?? '',
  seguradoras: [],
  observacao: '',
  apoliceRenovadaId: '',
});

interface CotacaoExistente {
  id: number;
  data: string;
  status: string;
  ramoId: number;
  ramo: string;
  tipo: string;
  responsavel: string;
  seguradoras: string[];
}

const PASSOS = [
  { chave: 'identificacao', rotulo: 'Identificação' },
  { chave: 'contato', rotulo: 'Contato' },
  { chave: 'endereco', rotulo: 'Endereço' },
  { chave: 'cotacao', rotulo: 'Cotação' },
] as const;
const ULTIMO = PASSOS.length - 1;
/**
 * Ficha de cliente CADASTRADO (usuário, 11/11/2026): sem a aba Cotação; com Apólices, Atendimento
 * (as ocorrências vão para ela); Financeiro desde 25/11/2026 e o sinistro dentro do atendimento. A cotação fica no Novo cliente e na "+ Nova cotação".
 */
const ABAS_FICHA = [
  PASSOS[0],
  PASSOS[1],
  PASSOS[2],
  { chave: 'apolices', rotulo: 'Seguros' },
  { chave: 'financeiro', rotulo: 'Financeiro' },
  { chave: 'atendimento', rotulo: 'Atendimento' },
] as const;
const ABA_ATENDIMENTO = 5;
/**
 * Ficha do cliente em GRUPOS no topo + menu lateral com as seções de cada grupo (usuário, 25/11/2026:
 * "separações laterais pelo cadastro, financeiro e atendimento", como o sistema dos prints).
 * `passo` continua sendo o painel: 0–2 = Cadastro (Identificação, Contato, Endereço), 3 = Apólices,
 * 4 = Financeiro, 5 = Atendimento.
 */
const GRUPOS_FICHA: { chave: string; rotulo: string; icone: NomeIcone; passos: number[] }[] = [
  { chave: 'cadastro', rotulo: 'Cadastro', icone: 'identificacao', passos: [0, 1, 2] },
  { chave: 'apolices', rotulo: 'Seguros', icone: 'apolices', passos: [3] },
  { chave: 'financeiro', rotulo: 'Financeiro', icone: 'comissoes', passos: [4] },
  { chave: 'atendimento', rotulo: 'Atendimento', icone: 'atendimento', passos: [ABA_ATENDIMENTO] },
];
const ICONE_CADASTRO: NomeIcone[] = ['identificacao', 'telefone', 'endereco'];
interface ItemLateral {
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

interface Telefone {
  tipo: string;
  numero: string;
  whatsapp: boolean;
  principal: boolean;
}
interface Email {
  email: string;
  principal: boolean;
}
interface Endereco {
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
interface Dados {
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

interface ClienteApi extends Omit<Dados, 'grupoClienteId' | 'endereco'> {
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

interface RespostaDocumento {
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

interface RespostaCep {
  cep: string;
  fonte: 'base' | 'api';
  logradouro: { id: number; tipo: string; nome: string; bairro: string | null } | null;
  municipio: { id: number; nome: string };
  estado: { id: number; sigla: string; nome: string };
  sugestao?: { tipo: string; nome: string; bairro: string | null };
}

type Situacao = { situacao: 'parado' | 'consultando' | 'ok' | 'erro' | 'aviso'; mensagem?: string };

const ESTADOS_CIVIS = [
  ['solteiro', 'Solteiro(a)'],
  ['casado', 'Casado(a)'],
  ['uniao_estavel', 'União estável'],
  ['divorciado', 'Divorciado(a)'],
  ['separado', 'Separado(a)'],
  ['viuvo', 'Viúvo(a)'],
] as const;

const TIPOS_TELEFONE = [
  ['celular', 'Celular'],
  ['fixo', 'Fixo'],
  ['comercial', 'Comercial'],
] as const;

const ENDERECO_VAZIO: Endereco = { cep: '', logradouroId: null, estadoId: '', municipioId: '', tipo: 'Rua', logradouro: '', bairro: '', numero: '', complemento: '' };

function vazio(): Dados {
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

const soDigitos = (v: string) => v.replace(/\D/g, '');

function mascaraDocumento(v: string): string {
  const s = v.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 14);
  if (s.length <= 11 && /^\d*$/.test(s)) {
    return s.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  return s
    .replace(/^(\w{2})(\w)/, '$1.$2')
    .replace(/^(\w{2})\.(\w{3})(\w)/, '$1.$2.$3')
    .replace(/\.(\w{3})(\w)/, '.$1/$2')
    .replace(/(\w{4})(\w{1,2})$/, '$1-$2');
}

function mascaraTelefone(v: string): string {
  const d = soDigitos(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Minúsculas e sem acento, para a busca ("saude" acha "Saúde"). */
const normalizar = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const mascaraCep = (v: string) => soDigitos(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

function tipoDoDocumento(documento: string): 'PF' | 'PJ' | null {
  const s = documento.replace(/[^0-9A-Za-z]/g, '');
  return s.length === 11 ? 'PF' : s.length === 14 ? 'PJ' : null;
}

// ─────────── componente ───────────

interface Props {
  aberto: boolean;
  aoFechar: () => void;
  /** Editar um cliente existente (sem = novo). */
  clienteId?: number | null;
  /** Chamado após salvar (ex.: atualizar uma lista). */
  aoSalvar?: (cliente: ClienteApi) => void;
  /** 'cotacao' = "+ Nova cotação": cliente existente é carregado pelo CPF/CNPJ e o fim é abrir a cotação. */
  modo?: 'cliente' | 'cotacao';
}

export function ModalCliente({ aberto, aoFechar, clienteId = null, aoSalvar, modo = 'cliente' }: Props): React.JSX.Element {
  const id = useId();
  const router = useRouter();
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [dados, setDados] = useState<Dados>(vazio);
  const [tipoFixo, setTipoFixo] = useState<'PF' | 'PJ' | null>(null);
  const [doc, setDoc] = useState<Situacao>({ situacao: 'parado' });
  const [docBloqueia, setDocBloqueia] = useState(false);
  const [cep, setCep] = useState<Situacao>({ situacao: 'parado' });
  /** Endereço veio do CEP: estado/município travados. */
  const [cepTravou, setCepTravou] = useState(false);
  /** Razão social veio validada da API: só muda consultando de novo. */
  const [razaoTravada, setRazaoTravada] = useState(false);
  const [revalidando, setRevalidando] = useState(false);
  const [situacao, setSituacao] = useState<ClienteApi['situacao']>(null);
  /** Marcações do cliente (destaque e ocorrências) e as apólices para ligar a ocorrência. */
  const [marcacoes, setMarcacoes] = useState<Marcacoes | null>(null);
  const [apolicesCli, setApolicesCli] = useState<ClienteApi['apolices']>([]);
  const [municipios, setMunicipios] = useState<{ id: number; nome: string }[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [salvo, setSalvo] = useState<ClienteApi | null>(null);
  /** Grupo sem cotação (13/11/2026): o cadastro foi salvo e virou pendência de importação deste grupo. */
  const [pendenciaDe, setPendenciaDe] = useState<string | null>(null);
  const [passo, setPasso] = useState(0);
  /** Ficha (abas Apólices e Atendimento) do cliente cadastrado. */
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const permissaoPessoa = usePermissaoTela('pessoa');
  /** Cotações a abrir, por ramo marcado. */
  const [nova, setNova] = useState<NovaCotacao>(cotacaoVazia(null));
  const [existentes, setExistentes] = useState<CotacaoExistente[]>([]);
  /** Tela de valores das seguradoras: quais cotações e o que fazer ao concluir. */
  const [valores, setValores] = useState<{ ids: number[]; depois: 'fechar' | 'salvo' | 'voltar'; cliente?: ClienteApi } | null>(null);
  /** Aba Ramos: busca (sem acento, nome ou descrição) e "só marcados". */
  const [buscaRamo, setBuscaRamo] = useState('');
  /** Linha recém-adicionada em Contato (recebe o foco). */
  const [novoItem, setNovoItem] = useState<'tel' | 'email' | null>(null);
  /** Modo cotação: cliente já cadastrado achado pelo CPF/CNPJ (passa a ser editado). */
  const [achadoId, setAchadoId] = useState<number | null>(null);
  const temporizadorDoc = useRef<ReturnType<typeof setTimeout> | null>(null);
  const temporizadorCep = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tipo = tipoFixo ?? tipoDoDocumento(dados.documento);
  /** + Nova cotação pela aba Seguros da ficha (25/11/2026): a própria ficha entra no modo cotação, cliente já carregado. */
  const [cotarAqui, setCotarAqui] = useState(false);
  const cotando = modo === 'cotacao' || cotarAqui;
  const alvoId = clienteId ?? achadoId;
  const editando = alvoId !== null;
  /** Cadastro novo e modo cotação andam aba a aba (Próximo); a edição salva de qualquer aba. */
  const passoAPasso = !editando || cotando;
  const nomeTravado = tipo === 'PJ' && razaoTravada;
  /** Abrir um cliente já cadastrado (não é Novo cliente nem "+ Nova cotação"). */
  const fichaCli = clienteId !== null && !cotando;
  const abas: readonly { chave: string; rotulo: string }[] = fichaCli ? ABAS_FICHA : PASSOS;
  const ultimaAba = abas.length - 1;
  // Ficha: seção escolhida no menu lateral de Apólices e de Atendimento (25/11/2026).
  const [filtroApolice, setFiltroApolice] = useState('todas');
  const [secaoAtd, setSecaoAtd] = useState<'historico' | 'sinistros' | 'ocorrencias'>('historico');
  const [secaoFin, setSecaoFin] = useState<'recebidas' | 'pendentes'>('recebidas');
  /** Apólice aberta no detalhe da aba Seguros (25/11/2026) */
  const [apoliceAberta, setApoliceAberta] = useState<number | null>(null);
  const paineisRef = useRef<HTMLDivElement>(null);
  // Trocar de aba, seção ou apólice sempre começa do topo (abrir pela Pendentes vinha rolado no meio).
  useEffect(() => {
    paineisRef.current?.scrollTo({ top: 0 });
  }, [passo, apoliceAberta, secaoFin, secaoAtd, filtroApolice]);
  const financeiro = useFinanceiroCliente(aberto && fichaCli ? clienteId : null);

  const termo = normalizar(buscaRamo.trim());
  const ramosVisiveis = (opcoes?.ramos ?? []).filter(
    (r) => !termo || normalizar(`${r.nome} ${r.descricao ?? ''}`).includes(termo),
  );

  /** Endereço numa linha, como vai ficar salvo (só quando já tem rua). */
  const enderecoResumo = (() => {
    const e = dados.endereco;
    if (!e.logradouro.trim()) return null;
    const cidade = municipios.find((m) => String(m.id) === e.municipioId)?.nome;
    const uf = opcoes?.estados.find((x) => String(x.id) === e.estadoId)?.sigla;
    return [
      `${e.tipo} ${e.logradouro.trim()}`,
      e.bairro.trim(),
      cidade && uf ? `${cidade}/${uf}` : cidade ?? uf,
      e.cep ? `CEP ${e.cep}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  })();

  // Abrir: carrega listas (e o cliente, se for edição); fechar: limpa tudo.
  useEffect(() => {
    if (!aberto) return;
    let cancelado = false;
    void (async () => {
      setCarregando(true);
      try {
        const [o, c] = await Promise.all([
          api<Opcoes>('/api/clientes/opcoes'),
          clienteId !== null ? api<ClienteApi>(`/api/clientes/${clienteId}`) : Promise.resolve(null),
        ]);
        if (cancelado) return;
        setOpcoes(o);
        if (c) {
          aplicarCliente(c, o);
        } else {
          const padrao = o.gruposCliente.find((g) => g.padrao);
          setDados((d) => ({ ...d, grupoClienteId: padrao ? String(padrao.id) : '' }));
        }
      } catch (e) {
        if (!cancelado) setErro(mensagemDeErro(e));
      } finally {
        if (!cancelado) setCarregando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [aberto, clienteId]);

  // Ficha do cliente cadastrado: apólices, atendimentos e cotações.
  useEffect(() => {
    if (!aberto || !fichaCli || clienteId === null) return;
    let cancelado = false;
    api<Ficha>(`/api/clientes/${clienteId}/ficha`)
      .then((f) => !cancelado && setFicha(f))
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [aberto, fichaCli, clienteId]);

  /** Põe na tela um cliente já cadastrado (edição ou achado pelo CPF/CNPJ no modo cotação). */
  function aplicarCliente(c: ClienteApi, o: Opcoes) {
          setTipoFixo(c.tipoPessoa);
          setDados({
            ...vazio(),
            ...c,
            documento: mascaraDocumento(c.documento),
            grupoClienteId: String(c.grupoClienteId),
            telefones: c.telefones.length ? c.telefones.map((t) => ({ ...t, numero: mascaraTelefone(t.numero) })) : vazio().telefones,
            // Cliente cadastrado sem e-mail: lista vazia ("Nenhum e-mail"), não uma linha em branco marcada Principal (25/11/2026).
            emails: c.emails,
            endereco: c.endereco
              ? { ...c.endereco, cep: mascaraCep(c.endereco.cep), estadoId: String(c.endereco.estadoId), municipioId: String(c.endereco.municipioId) }
              : { ...ENDERECO_VAZIO },
          });
          setCepTravou(!!c.endereco?.cep);
          setRazaoTravada(c.razaoSocialValidada);
          setSituacao(c.situacao);
          setMarcacoes(c.marcacoes);
          setApolicesCli(c.apolices);
          setExistentes(c.cotacoes);
          setNova(cotacaoVazia(o.meuProdutor));
  }

  // Municípios do estado escolhido (endereço digitado ou vindo do CEP).
  const estadoId = dados.endereco.estadoId;
  useEffect(() => {
    if (!estadoId) return;
    let cancelado = false;
    api<{ id: number; nome: string }[]>(`/api/enderecos/estados/${estadoId}/municipios`)
      .then((l) => !cancelado && setMunicipios(l))
      .catch(() => !cancelado && setMunicipios([]));
    return () => {
      cancelado = true;
    };
  }, [estadoId]);

  function fechar() {
    setCotarAqui(false);
    if (temporizadorDoc.current) clearTimeout(temporizadorDoc.current);
    if (temporizadorCep.current) clearTimeout(temporizadorCep.current);
    setDados(vazio());
    setTipoFixo(null);
    setDoc({ situacao: 'parado' });
    setDocBloqueia(false);
    setCep({ situacao: 'parado' });
    setCepTravou(false);
    setRazaoTravada(false);
    setMunicipios([]);
    setErro(null);
    setSalvo(null);
    setPendenciaDe(null);
    setValores(null);
    setPasso(0);
    setFicha(null);
    setFiltroApolice('todas');
    setSecaoAtd('historico');
    setSecaoFin('recebidas');
    setApoliceAberta(null);
    setNova(cotacaoVazia(null));
    setExistentes([]);
    setBuscaRamo('');
    setNovoItem(null);
    setAchadoId(null);
    aoFechar();
  }

  // ─────────── passos ───────────


  /** Mensagem do primeiro problema da aba, ou null se ela está boa. */
  function problemaDoPasso(i: number): string | null {
    if (i === 0) {
      if (!tipo) return 'Informe um CPF ou CNPJ completo.';
      if (doc.situacao === 'consultando') return 'Aguarde a consulta do documento.';
      if (docBloqueia) return doc.mensagem ?? 'Verifique o CPF/CNPJ.';
      if (!dados.nome.trim()) return tipo === 'PJ' ? 'Informe a razão social.' : 'Informe o nome do cliente.';
      if (dados.especial && !marcacoes?.especial && !dados.especialMotivo.trim()) return 'Informe o motivo de marcar o cliente como Especial.';
    }
    if (i === 1) {
      for (const t of dados.telefones) {
        const d = soDigitos(t.numero);
        if (d && !/^[1-9]\d\d{8,9}$/.test(d)) return `Telefone incompleto: ${t.numero}. Use DDD + número.`;
      }
      for (const m of dados.emails) if (m.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email.trim())) return `E-mail inválido: ${m.email}.`;
      // Telefone obrigatório (usuário, 25/11/2026); vale também para cliente antigo, ao salvar.
      if (!dados.telefones.some((t) => soDigitos(t.numero))) return 'Informe pelo menos um telefone do cliente.';
    }
    if (i === 2) {
      const en = dados.endereco;
      const cepDig = soDigitos(en.cep);
      if (cepDig && cepDig.length !== 8) return 'CEP incompleto.';
      if (cep.situacao === 'consultando') return 'Aguarde a consulta do CEP.';
      // Endereço obrigatório (usuário, 25/11/2026): CEP, estado, município, logradouro e bairro.
      if (!cepDig) return 'Informe o CEP do endereço ("Não sei o CEP" abre a busca dos Correios).';
      if (!en.municipioId) return 'Selecione o estado e o município.';
      if (!en.logradouro.trim()) return 'Informe o logradouro (rua, avenida...).';
      if (!en.bairro.trim()) return 'Informe o bairro.';
    }
    if (i === 3) {
      if (cotando && !opcoes?.podeCotar) return 'Seu perfil não tem permissão para abrir cotações.';
      if (cotando && !nova.tipoSeguroId) return 'Escolha primeiro o tipo: Seguro novo, Renovação ou Prospecção.';
      if (cotando && !nova.ramoId) return 'Escolha o ramo a cotar.';
      if (nova.ramoId) {
        if (!nova.tipoSeguroId) return 'Escolha o tipo: Seguro novo, Renovação ou Prospecção.';
        if (renovacao && apolicesRenovaveis.length > 0 && !nova.apoliceRenovadaId)
          return 'Renovação: escolha a apólice anterior que está sendo renovada (ou "Não está no sistema").';
        if (ramoSel?.veiculo) {
          if (!grupoSel) return `Escolha o grupo de produção da cotação de ${ramoSel.nome}.`;
          if (grupoSel.exige === 'loja' && !nova.localId) return `Informe a loja (${grupoSel.nome}).`;
          if (grupoSel.exige === 'pa' && !nova.localId) return `Informe o PA da Credi (${grupoSel.nome}).`;
        }
        if (produtorTravado && !opcoes?.meuProdutor) return 'Seu usuário não está ligado a um funcionário, então não dá para preencher o produtor. Peça para cadastrar você em Configurações › Funcionários (com o mesmo e-mail do login).';
        if (!produtorTravado && !nova.produtor) return 'Informe o produtor que está efetivando a cotação.';
      }
    }
    return null;
  }

  /** Vai para a aba `alvo`; à frente, só passa pelas abas válidas. */
  function irPara(alvo: number) {
    // Na ficha do cliente cadastrado as abas são livres (consultar apólices, financeiro...); valida só ao salvar.
    if (alvo > passo && !fichaCli) {
      for (let i = passo; i < alvo; i++) {
        const p = problemaDoPasso(i);
        if (p) {
          setPasso(i);
          setErro(p);
          return;
        }
      }
    }
    setErro(null);
    setNovoItem(null);
    setPasso(alvo);
  }

  // ─────────── ramos e cotações ───────────

  const emAndamento = (ramoId: number) => existentes.some((c) => c.ramoId === ramoId && (c.status === 'Em andamento' || c.status === 'Aguardando retorno'));

  // Cotação nova: o que foi escolhido e o que cada escolha pede.
  const ramoSel = opcoes?.ramos.find((r) => String(r.id) === nova.ramoId) ?? null;
  /** Renovação (25/11/2026): o tipo pede a apólice anterior; candidatas = apólices do cliente no ramo escolhido */
  const renovacao = !!opcoes?.tiposSeguro.find((t) => String(t.id) === nova.tipoSeguroId)?.exige_apolice_anterior;
  const apolicesRenovaveis = ramoSel ? apolicesCli.filter((a) => a.ramoId === ramoSel.id).sort((x, y) => y.fim.localeCompare(x.fim)) : [];
  const grupoSel = ramoSel?.veiculo ? (opcoes?.gruposProducao.find((g) => String(g.id) === nova.grupoId) ?? null) : null;
  const produtorDeLoja = grupoSel?.produtor === 'loja';
  // Teleport - Loja, Teleport - Escritório, Porto Atendimento (13/11/2026): não abre cotação, vira pendência de importação.
  const semCotacao = !!grupoSel?.semCotacao;
  // Produtor da corretora: o funcionário de quem opera, travado — salvo perfil que escolhe
  // (Administrador, Gestão, Supervisor...). Teleport - Loja: escolhe o produtor de loja.
  const produtorTravado = !produtorDeLoja && !opcoes?.escolheProdutor;

  const alterarNova = (parcial: Partial<NovaCotacao>) => {
    setErro(null);
    setNova((n) => ({ ...n, ...parcial }));
  };

  /** Troca de grupo: o local não vale mais; o produtor muda de lista (corretora ↔ loja). */
  function escolherGrupo(grupoId: string) {
    const g = opcoes?.gruposProducao.find((x) => String(x.id) === grupoId);
    const deLoja = g?.produtor === 'loja';
    setErro(null);
    setNova((n) => ({
      ...n,
      grupoId,
      localId: '',
      produtor: deLoja ? (n.produtor.startsWith('l') ? n.produtor : '') : n.produtor.startsWith('f') ? n.produtor : (opcoes?.meuProdutor ?? ''),
    }));
  }

  function escolherRamo(ramoId: string) {
    setErro(null);
    setBuscaRamo('');
    setNova((n) => ({ ...n, ramoId, grupoId: '', localId: '', seguradoras: [], apoliceRenovadaId: '', produtor: n.produtor.startsWith('f') ? n.produtor : (opcoes?.meuProdutor ?? '') }));
  }

  const definir = <K extends keyof Dados>(campo: K, valor: Dados[K]) => {
    setErro(null); // mexeu no campo: o aviso anterior não vale mais
    setDados((d) => ({ ...d, [campo]: valor }));
  };
  const definirEndereco = (parcial: Partial<Endereco>) => setDados((d) => ({ ...d, endereco: { ...d.endereco, ...parcial } }));

  // ─────────── CPF/CNPJ ───────────

  function aoDigitarDocumento(valor: string) {
    const mascarado = mascaraDocumento(valor);
    definir('documento', mascarado);
    if (temporizadorDoc.current) clearTimeout(temporizadorDoc.current);
    setDocBloqueia(false);
    if (razaoTravada) {
      // Outro documento: a razão social validada do anterior não vale mais.
      setRazaoTravada(false);
      setDados((d) => ({ ...d, nome: '' }));
    }
    if (!tipoDoDocumento(mascarado)) {
      setDoc({ situacao: 'parado' });
      return;
    }
    temporizadorDoc.current = setTimeout(() => void consultarDocumento(mascarado), 350);
  }

  async function consultarDocumento(documento: string) {
    setDoc({ situacao: 'consultando', mensagem: 'Consultando documento…' });
    try {
      const r = await api<RespostaDocumento>(`/api/clientes/documento/${encodeURIComponent(documento.replace(/[^0-9A-Za-z]/g, ''))}`);
      if (r.existente && cotando && opcoes) {
        const existente = r.existente;
        const c = await api<ClienteApi>(`/api/clientes/${existente.id}`);
        aplicarCliente(c, opcoes);
        setAchadoId(existente.id);
        setDoc({ situacao: 'ok', mensagem: `Cliente já cadastrado (nº ${existente.id}): dados carregados. Confira contato e endereço e siga para a cotação.` });
        return;
      }
      if (r.existente) {
        setDocBloqueia(true);
        setDoc({ situacao: 'erro', mensagem: `Já cadastrado: ${r.existente.nome} (cliente nº ${r.existente.id}).` });
        return;
      }
      const c = r.consulta!;
      if (!c.valido) {
        setDocBloqueia(true);
        setDoc({ situacao: 'erro', mensagem: c.mensagem ?? `${r.tipo} inválido.` });
        return;
      }
      if (r.tipo === 'CNPJ' && c.encontrado && c.resumo) {
        preencherPeloCnpj(c.resumo);
        setRazaoTravada(!!c.resumo.razaoSocial);
        const situacao = c.situacao ? ` · situação ${c.situacao}` : '';
        setDoc({ situacao: c.situacao && c.situacao !== 'ATIVA' ? 'aviso' : 'ok', mensagem: `CNPJ encontrado na Receita${situacao}. Dados preenchidos — confira.` });
        return;
      }
      if (r.tipo === 'CNPJ' && c.encontrado === false) {
        setDoc({ situacao: 'aviso', mensagem: c.mensagem ?? 'CNPJ não encontrado na Receita.' });
        return;
      }
      // BrasilAPI de CPF só confirma o CPF e a região fiscal (não traz nome — ver ESTRUTURA.md).
      const ufs = r.tipo === 'CPF' && c.resumo?.ufs?.length ? ` · região fiscal ${c.resumo.regiaoFiscal}: ${c.resumo.ufs.join(', ')}` : '';
      setDoc({ situacao: c.mensagem ? 'aviso' : 'ok', mensagem: c.fonte === 'local' && c.mensagem ? c.mensagem : `${r.tipo} válido${ufs}.` });
    } catch (e) {
      setDoc({ situacao: 'erro', mensagem: mensagemDeErro(e) });
    }
  }

  /** Consulta o CNPJ na API de novo (ignora o cache) e atualiza a razão social travada. */
  async function revalidarCnpj() {
    setRevalidando(true);
    try {
      const c = await api<NonNullable<RespostaDocumento['consulta']>>(`/api/documentos/cnpj/${dados.documento.replace(/[^0-9A-Za-z]/g, '')}?forcar=1`);
      const razao = c.encontrado && c.resumo?.razaoSocial ? String(c.resumo.razaoSocial) : null;
      if (razao) {
        setDados((d) => ({ ...d, nome: razao }));
        setDoc({ situacao: c.situacao && c.situacao !== 'ATIVA' ? 'aviso' : 'ok', mensagem: `Consultado agora na Receita${c.situacao ? ` · situação ${c.situacao}` : ''}.` });
      } else {
        setDoc({ situacao: 'aviso', mensagem: c.mensagem ?? 'A Receita não respondeu agora; a razão social validada anteriormente continua valendo.' });
      }
    } catch (e) {
      setDoc({ situacao: 'erro', mensagem: mensagemDeErro(e) });
    } finally {
      setRevalidando(false);
    }
  }

  /** Preenche só o que está vazio: o que o usuário digitou prevalece (exceto a razão social). */
  function preencherPeloCnpj(resumo: NonNullable<NonNullable<RespostaDocumento['consulta']>['resumo']>) {
    setDados((d) => {
      const tel = resumo.telefone ? soDigitos(resumo.telefone) : '';
      const semTelefone = d.telefones.every((t) => !soDigitos(t.numero));
      const semEmail = d.emails.every((m) => !m.email.trim());
      return {
        ...d,
        // Razão social da Receita prevalece sobre a digitada (e fica travada).
        nome: resumo.razaoSocial ? String(resumo.razaoSocial) : d.nome,
        nomeFantasia: d.nomeFantasia || String(resumo.nomeFantasia ?? ''),
        telefones: semTelefone && tel.length >= 10 ? [{ tipo: 'comercial', numero: mascaraTelefone(tel), whatsapp: false, principal: true }] : d.telefones,
        emails: semEmail && resumo.email ? [{ email: String(resumo.email).toLowerCase(), principal: true }] : d.emails,
        endereco:
          !d.endereco.cep && resumo.endereco?.cep
            ? { ...d.endereco, cep: mascaraCep(resumo.endereco.cep), numero: resumo.endereco.numero ?? '', complemento: resumo.endereco.complemento ?? '' }
            : d.endereco,
      };
    });
    const cepCnpj = resumo.endereco?.cep ? soDigitos(resumo.endereco.cep) : '';
    if (cepCnpj.length === 8 && !dados.endereco.cep) void consultarCep(cepCnpj);
  }

  // ─────────── CEP ───────────

  function aoDigitarCep(valor: string) {
    const mascarado = mascaraCep(valor);
    definirEndereco({ cep: mascarado });
    if (temporizadorCep.current) clearTimeout(temporizadorCep.current);
    const d = soDigitos(mascarado);
    if (d.length !== 8) {
      setCep({ situacao: 'parado' });
      if (cepTravou) {
        // CEP mudou: o endereço anterior não vale mais.
        setCepTravou(false);
        definirEndereco({ cep: mascarado, logradouroId: null, estadoId: '', municipioId: '', logradouro: '', bairro: '' });
      }
      return;
    }
    temporizadorCep.current = setTimeout(() => void consultarCep(d), 350);
  }

  async function consultarCep(digitos: string) {
    setCep({ situacao: 'consultando', mensagem: 'Consultando CEP…' });
    try {
      const r = await api<RespostaCep>(`/api/enderecos/cep/${digitos}`);
      const rua = r.logradouro ?? r.sugestao ?? null;
      definirEndereco({
        cep: mascaraCep(digitos),
        logradouroId: r.logradouro?.id ?? null,
        estadoId: String(r.estado.id),
        municipioId: String(r.municipio.id),
        ...(rua ? { tipo: rua.tipo, logradouro: rua.nome, bairro: rua.bairro ?? '' } : { logradouro: '', bairro: '' }),
      });
      setCepTravou(true);
      setCep({
        situacao: 'ok',
        mensagem: `${r.municipio.nome}/${r.estado.sigla}${rua ? '' : ' — CEP geral da cidade: digite a rua'}${r.fonte === 'api' ? ' (consultado na API e cadastrado no sistema)' : ''}.`,
      });
    } catch (e) {
      setCepTravou(false);
      definirEndereco({ logradouroId: null });
      setCep({ situacao: 'aviso', mensagem: `${mensagemDeErro(e)} Preencha o endereço abaixo.` });
    }
  }

  /** Mexer na rua desliga o vínculo com o logradouro da base (o backend acha ou cria outro). */
  const editarRua = (parcial: Partial<Endereco>) => definirEndereco({ ...parcial, logradouroId: null });

  // ─────────── listas de telefone/e-mail ───────────

  function alterarTelefone(i: number, parcial: Partial<Telefone>) {
    setDados((d) => ({
      ...d,
      telefones: d.telefones.map((t, j) => (j === i ? { ...t, ...parcial } : parcial.principal ? { ...t, principal: false } : t)),
    }));
  }
  function removerTelefone(i: number) {
    setDados((d) => {
      const lista = d.telefones.filter((_, j) => j !== i);
      if (lista.length && !lista.some((t) => t.principal)) lista[0] = { ...lista[0]!, principal: true };
      return { ...d, telefones: lista };
    });
  }
  function alterarEmail(i: number, parcial: Partial<Email>) {
    setDados((d) => ({
      ...d,
      emails: d.emails.map((m, j) => (j === i ? { ...m, ...parcial } : parcial.principal ? { ...m, principal: false } : m)),
    }));
  }
  function removerEmail(i: number) {
    setDados((d) => {
      const lista = d.emails.filter((_, j) => j !== i);
      if (lista.length && !lista.some((m) => m.principal)) lista[0] = { ...lista[0]!, principal: true };
      return { ...d, emails: lista };
    });
  }

  // ─────────── nova cotação pela ficha (aba Seguros) ───────────

  function iniciarCotacao() {
    setNova(cotacaoVazia(opcoes?.meuProdutor ?? null));
    setBuscaRamo('');
    setErro(null);
    setCotarAqui(true);
    setPasso(3); // etapa Cotação; o Salvar ainda confere Identificação, Contato e Endereço
  }
  function voltarAFicha() {
    setNova(cotacaoVazia(opcoes?.meuProdutor ?? null));
    setErro(null);
    setCotarAqui(false);
    setPasso(3); // Seguros
  }

  // ─────────── salvar ───────────

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    // Enter no meio do cadastro novo = Próximo (não salva pela metade).
    if (passoAPasso && passo < ULTIMO) {
      irPara(passo + 1);
      return;
    }
    for (let i = 0; i <= ULTIMO; i++) {
      const p = problemaDoPasso(i);
      if (p) {
        setPasso(i);
        setErro(p);
        return;
      }
    }
    setErro(null);
    setSalvando(true);
    const en = dados.endereco;
    const corpo = {
      ...dados,
      grupoClienteId: dados.grupoClienteId || null,
      telefones: dados.telefones.map((t) => ({ ...t, numero: soDigitos(t.numero) })),
      endereco: en.cep || en.logradouro ? { ...en, cep: soDigitos(en.cep), municipioId: en.municipioId ? Number(en.municipioId) : null } : null,
      cotacoes: nova.ramoId
        ? [
            {
              ramoId: Number(nova.ramoId),
              tipoSeguroId: Number(nova.tipoSeguroId),
              grupoProducaoId: grupoSel ? grupoSel.id : null,
              localId: grupoSel?.exige && nova.localId ? Number(nova.localId) : null,
              produtor: produtorTravado ? opcoes?.meuProdutor : nova.produtor,
              seguradoras: nova.seguradoras,
              observacao: nova.observacao,
              apoliceRenovadaId: renovacao && nova.apoliceRenovadaId && nova.apoliceRenovadaId !== 'fora' ? Number(nova.apoliceRenovadaId) : null,
            },
          ]
        : [],
    };
    try {
      const c = editando
        ? await api<ClienteApi>(`/api/clientes/${alvoId}`, { metodo: 'PUT', corpo })
        : await api<ClienteApi>('/api/clientes', { metodo: 'POST', corpo });
      aoSalvar?.(c);
      // Abriu cotação: antes de fechar, os valores de cada seguradora.
      const novasIds = c.cotacoes.filter((x) => !existentes.some((e) => e.id === x.id)).map((x) => x.id);
      setExistentes(c.cotacoes);
      setNova(cotacaoVazia(opcoes?.meuProdutor ?? null));
      if (semCotacao) {
        setPendenciaDe(grupoSel?.nome ?? '');
        setSalvo(c);
      } else if (novasIds.length) setValores({ ids: novasIds, depois: editando || cotando ? 'fechar' : 'salvo', cliente: c });
      else if (editando) fechar();
      else setSalvo(c);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }

  function cadastrarOutro() {
    const padrao = opcoes?.gruposCliente.find((g) => g.padrao);
    setDados({ ...vazio(), grupoClienteId: padrao ? String(padrao.id) : '' });
    setDoc({ situacao: 'parado' });
    setDocBloqueia(false);
    setCep({ situacao: 'parado' });
    setCepTravou(false);
    setRazaoTravada(false);
    setErro(null);
    setSalvo(null);
    setPendenciaDe(null);
    setPasso(0);
    setNova(cotacaoVazia(opcoes?.meuProdutor ?? null));
    setBuscaRamo('');
    setNovoItem(null);
    setAchadoId(null);
    setTipoFixo(null);
    setSituacao(null);
    setMarcacoes(null);
    setApolicesCli([]);
    setExistentes([]);
    setMunicipios([]);
  }

  // ─────────── renderização ───────────

  const status = (s: Situacao) =>
    s.situacao === 'parado' || !s.mensagem ? null : (
      <small className={`cad-consulta cad-consulta--${s.situacao}`} role={s.situacao === 'erro' ? 'alert' : 'status'}>
        {s.mensagem}
      </small>
    );

  const rotulo = (campo: string, texto: string, obrigatorio = false) => (
    <label htmlFor={`${id}-${campo}`}>
      {texto}
      {obrigatorio && <span className="cad-campo__obrigatorio" aria-hidden="true"> *</span>}
    </label>
  );

  const titulo = cotando ? 'Nova cotação' : editando ? 'Editar cliente' : 'Novo cliente';
  const descricao = cotando
    ? cotarAqui
      ? `${dados.nome} · escolha o tipo e o ramo a cotar`
      : achadoId
      ? `${dados.nome} · cliente já cadastrado — confira os dados e siga para a cotação`
      : 'Comece pelo CPF ou CNPJ do cliente.'
    : editando
      ? `${dados.nome} · ${situacao ? situacao.nome : 'ainda não é cliente (sem apólice)'}`
      : 'Comece pelo CPF ou CNPJ.';

  if (valores) {
    // Finalizar (usuário, 11/11/2026): salva os valores e abre Cotações com esta cotação aberta
    // (coluna "Em cotação" do quadro). "Voltar ao cliente" só volta.
    const concluir = () => {
      if (valores.depois === 'voltar') return setValores(null);
      const cotacaoId = valores.ids[0];
      fechar();
      if (cotacaoId) router.push(`/cotacoes?cotacao=${cotacaoId}`);
    };
    return (
      <Modal aberto={aberto} aoFechar={fechar} titulo="Cotação" descricao={`${valores.cliente?.nome ?? dados.nome} · veículo e valores das seguradoras`} tamanho="largo" alturaFixa>
        <CotacaoDetalhe
          ids={valores.ids}
          rotuloConcluir={valores.depois === 'voltar' ? 'Voltar ao cliente' : 'Finalizar'}
          salvarAoConcluir={valores.depois !== 'voltar'}
          aoConcluir={concluir}
          aviso={
            valores.depois !== 'voltar' && (
              <p className="alerta alerta--sucesso" role="status">
                Cliente <strong>{valores.cliente?.nome}</strong> salvo e {valores.ids.length === 1 ? 'cotação aberta' : `${valores.ids.length} cotações abertas`}. Agora informe o valor de cada seguradora.
              </p>
            )
          }
        />
      </Modal>
    );
  }

  if (salvo) {
    return (
      <Modal aberto={aberto} aoFechar={fechar} titulo={titulo} tamanho="pequeno">
        <div className="cad-form">
          <p className="alerta alerta--sucesso" role="status">
            Cliente <strong>{salvo.nome}</strong> {editando || cotando ? 'salvo' : 'cadastrado'} (nº {salvo.id}).
          </p>
          {pendenciaDe !== null && (
            <p className="alerta alerta--aviso" role="note">
              {pendenciaDe} não abre cotação: as informações foram para <strong>Pendências de importação</strong>, no quadro do administrativo. A pendência sai sozinha quando a apólice chegar pela importação.
            </p>
          )}
          <div className="cad-acoes-form">
            <button type="button" className="botao botao--discreto" onClick={cadastrarOutro}>
              Cadastrar outro
            </button>
            <button type="button" className="botao botao--primario" onClick={fechar} autoFocus>
              Fechar
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const en = dados.endereco;

  // Ficha: grupo aberto e as seções dele no menu lateral (com contagem; ⚠ no Cadastro se falta obrigatório).
  const grupoAtual = GRUPOS_FICHA.find((g) => g.passos.includes(passo)) ?? GRUPOS_FICHA[0]!;
  const itensLaterais: ItemLateral[] = !fichaCli
    ? []
    : grupoAtual.chave === 'cadastro'
      ? PASSOS.slice(0, 3).map((p, i) => ({
          chave: p.chave,
          rotulo: p.rotulo,
          icone: ICONE_CADASTRO[i],
          alerta: problemaDoPasso(i),
          ativo: passo === i,
          ir: () => irPara(i),
        }))
      : grupoAtual.chave === 'apolices' && apoliceAberta !== null && ficha
        ? // Apólice aberta: o menu vira a lista das apólices do cliente (trocar de uma para outra)
          [
            { chave: 'voltar', rotulo: 'Todos os seguros', voltar: true, ativo: false, ir: () => setApoliceAberta(null) },
            ...ficha.apolices.map((a) => ({
              chave: `ap${a.id}`,
              rotulo: a.numero ?? 'sem número',
              sub: `${a.seguradora} · ${a.ramo}`,
              marca: /^cancel/i.test(a.status) ? 'critico' : a.efeito === 'vigente' ? 'ok' : a.efeito === 'pendente' ? 'atencao' : 'tranquilo',
              ativo: a.id === apoliceAberta,
              ir: () => setApoliceAberta(a.id),
            })),
          ]
      : grupoAtual.chave === 'apolices'
        ? filtrosDeApolice(ficha?.apolices ?? []).map((f) => ({
            chave: f.chave,
            rotulo: f.rotulo,
            total: f.total,
            ativo: filtroApolice === f.chave && apoliceAberta === null,
            ir: () => {
              setFiltroApolice(f.chave);
              setApoliceAberta(null);
            },
          }))
        : grupoAtual.chave === 'financeiro'
          ? [
              {
                chave: 'recebidas',
                rotulo: 'Recebidas',
                icone: 'comissoes' as NomeIcone,
                total: financeiro.parcelas?.length,
                ativo: secaoFin === 'recebidas',
                ir: () => setSecaoFin('recebidas'),
              },
              {
                chave: 'pendentes',
                rotulo: 'Pendentes',
                icone: 'renovacoes' as NomeIcone,
                total:
                  ficha && financeiro.parcelas
                    ? (({ comissao, primeiroPagamento }) => comissao.length + primeiroPagamento.length)(pendentesDoCliente(ficha, financeiro.parcelas))
                    : undefined,
                ativo: secaoFin === 'pendentes',
                ir: () => setSecaoFin('pendentes'),
              },
            ]
          : [
              {
                chave: 'historico',
                rotulo: 'Histórico',
                icone: 'atendimento' as NomeIcone,
                total: ficha ? ficha.atendimentos.length + ficha.cotacoes.length : undefined,
                ativo: secaoAtd === 'historico',
                ir: () => setSecaoAtd('historico'),
              },
              {
                chave: 'sinistros',
                rotulo: 'Sinistros',
                icone: 'sinistros' as NomeIcone,
                total: ficha?.atendimentos.filter((a) => a.sinistro).length,
                ativo: secaoAtd === 'sinistros',
                ir: () => setSecaoAtd('sinistros'),
              },
              {
                chave: 'ocorrencias',
                rotulo: 'Ocorrências',
                icone: 'auditoria' as NomeIcone,
                total: marcacoes?.ocorrencias.length,
                ativo: secaoAtd === 'ocorrencias',
                ir: () => setSecaoAtd('ocorrencias'),
              },
            ];

  return (
    <Modal aberto={aberto} aoFechar={fechar} titulo={titulo} descricao={descricao} tamanho="largo" alturaFixa>
      {carregando && !opcoes ? (
        <p className="texto-discreto cliente__carregando">Carregando…</p>
      ) : (
        // noValidate: a validação é nossa, por aba (a nativa travaria em campo de aba escondida).
        <form className={`cliente${fichaCli ? ' cliente--ficha' : ''}`} onSubmit={(e) => void enviar(e)} noValidate>
          {marcacoes && alvoId !== null && (
            <DestaqueCliente
              m={marcacoes}
              aoVerOcorrencias={() => {
                setPasso(fichaCli ? ABA_ATENDIMENTO : 0);
                if (fichaCli) setSecaoAtd('ocorrencias');
                setTimeout(() => document.getElementById(`ocorrencias-${alvoId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
              }}
            />
          )}
          {fichaCli ? (
            <div className="cliente__abas" role="tablist" aria-label="Ficha do cliente">
              {GRUPOS_FICHA.map((g) => (
                <button
                  key={g.chave}
                  type="button"
                  role="tab"
                  aria-selected={g === grupoAtual}
                  className={`cliente__aba${g === grupoAtual ? ' cliente__aba--ativa' : ''}`}
                  onClick={() => g !== grupoAtual && irPara(g.passos[0]!)}
                >
                  <Icone nome={g.icone} tamanho={16} className="cliente__aba-icone" />
                  {g.rotulo}
                </button>
              ))}
            </div>
          ) : (
          <div className="cliente__abas" role="tablist" aria-label="Etapas do cadastro">
            {abas.map((p, i) => (
              <button
                key={p.chave}
                type="button"
                role="tab"
                id={`${id}-t${i}`}
                aria-controls={`${id}-p${i}`}
                aria-selected={passo === i}
                className={`cliente__aba${passo === i ? ' cliente__aba--ativa' : ''}${i < passo && !fichaCli && !problemaDoPasso(i) ? ' cliente__aba--feita' : ''}`}
                onClick={() => irPara(i)}
              >
                <span className="cliente__aba-numero" aria-hidden="true">
                  {i < passo && !problemaDoPasso(i) ? '✓' : i + 1}
                </span>
                {p.rotulo}
              </button>
            ))}
          </div>
          )}

          <div className="cliente__corpo">
          {fichaCli && (
            <nav className="ficha-nav" aria-label={grupoAtual.rotulo}>
              <div className="ficha-nav__titulo">{grupoAtual.rotulo}</div>
              {itensLaterais.map((it) => (
                <button
                  key={it.chave}
                  type="button"
                  className={`ficha-nav__item${it.ativo ? ' ficha-nav__item--ativo' : ''}${it.voltar ? ' ficha-nav__item--voltar' : ''}`}
                  aria-current={it.ativo ? 'page' : undefined}
                  onClick={it.ir}
                >
                  {it.voltar && <span aria-hidden="true">←</span>}
                  {it.icone && <Icone nome={it.icone} tamanho={15} className="ficha-nav__icone" />}
                  {it.marca && <span className={`ficha-nav__marca ficha-nav__marca--${it.marca}`} aria-hidden="true" />}
                  <span className="ficha-nav__rotulo">
                    {it.rotulo}
                    {it.sub && <small className="ficha-nav__sub">{it.sub}</small>}
                  </span>
                  {it.alerta && (
                    <span className="ficha-nav__alerta" title={it.alerta} aria-label={`Falta: ${it.alerta}`}>
                      !
                    </span>
                  )}
                  {it.total !== undefined && <span className="ficha-nav__total">{it.total}</span>}
                </button>
              ))}
            </nav>
          )}
          <div className="cliente__paineis" ref={paineisRef}>
          {/* ─── 1. Identificação ─── */}
          <section className="cliente__painel" role="tabpanel" id={`${id}-p0`} aria-labelledby={`${id}-t0`} hidden={passo !== 0}>
            <div className="cliente__secao">
            <h3 className="cliente__secao-titulo">
              Documento e nome
              {tipo && <span className="cliente__selo">{tipo === 'PF' ? 'Pessoa física' : 'Pessoa jurídica'}</span>}
            </h3>
            <div className="cliente__grade cliente__grade--doc">
              <div className="cad-campo">
                {rotulo('documento', 'CPF ou CNPJ', true)}
                <input
                  id={`${id}-documento`}
                  value={dados.documento}
                  onChange={(e) => aoDigitarDocumento(e.target.value)}
                  readOnly={editando}
                  required
                  autoFocus={!editando}
                  autoComplete="off"
                  inputMode="text"
                  maxLength={18}
                  placeholder="000.000.000-00"
                />
                {status(doc)}
                {cotando && achadoId !== null && (
                  <button type="button" className="cliente__revalidar" onClick={cadastrarOutro}>
                    outro cliente
                  </button>
                )}
              </div>
              <div className="cad-campo cliente__span2">
                {nomeTravado ? (
                  <label htmlFor={`${id}-nome`}>
                    Razão social<span className="cad-campo__obrigatorio" aria-hidden="true"> *</span>
                    <span className="cad-campo__auto"> · validada na Receita</span>
                    <button type="button" className="cliente__revalidar" onClick={() => void revalidarCnpj()} disabled={revalidando}>
                      {revalidando ? 'consultando…' : 'consultar de novo'}
                    </button>
                  </label>
                ) : (
                  rotulo('nome', tipo === 'PJ' ? 'Razão social' : 'Nome completo', true)
                )}
                <input
                  id={`${id}-nome`}
                  value={dados.nome}
                  onChange={(e) => definir('nome', e.target.value)}
                  readOnly={nomeTravado}
                  title={nomeTravado ? 'Razão social validada na Receita: só muda consultando o CNPJ de novo.' : undefined}
                  required
                  maxLength={200}
                  autoComplete="off"
                />
              </div>
            </div>
            </div>

            {!tipo && (
              <p className="cliente__dica">Digite o CPF ou o CNPJ completo: os campos de pessoa física ou de empresa aparecem aqui, e o CNPJ já preenche os dados da Receita.</p>
            )}

            {tipo && (
            <div className="cliente__secao">
            <h3 className="cliente__secao-titulo">{tipo === 'PF' ? 'Dados pessoais' : 'Dados da empresa'}</h3>
            <div className="cliente__grade cliente__grade--pessoais">
              {tipo === 'PF' && (
                <>
                  <div className="cad-campo">
                    {rotulo('nascimento', 'Data de nascimento')}
                    <input
                      id={`${id}-nascimento`}
                      type="date"
                      value={dados.dataNascimento}
                      max={new Date().toISOString().slice(0, 10)}
                      min="1900-01-01"
                      onChange={(e) => definir('dataNascimento', e.target.value)}
                    />
                  </div>
                  <div className="cad-campo">
                    {rotulo('sexo', 'Sexo')}
                    <select id={`${id}-sexo`} value={dados.sexo} onChange={(e) => definir('sexo', e.target.value)}>
                      <option value="">— não informado —</option>
                      <option value="F">Feminino</option>
                      <option value="M">Masculino</option>
                    </select>
                  </div>
                  <div className="cad-campo">
                    {rotulo('civil', 'Estado civil')}
                    <select id={`${id}-civil`} value={dados.estadoCivil} onChange={(e) => definir('estadoCivil', e.target.value)}>
                      <option value="">— não informado —</option>
                      {ESTADOS_CIVIS.map(([v, r]) => (
                        <option key={v} value={v}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cad-campo">
                    {rotulo('rg', 'RG')}
                    <input id={`${id}-rg`} value={dados.rg} onChange={(e) => definir('rg', e.target.value)} maxLength={20} autoComplete="off" />
                  </div>
                  <div className="cad-campo cliente__span2">
                    {rotulo('profissao', 'Profissão')}
                    <input id={`${id}-profissao`} value={dados.profissao} onChange={(e) => definir('profissao', e.target.value)} maxLength={100} />
                  </div>
                </>
              )}


              {tipo === 'PJ' && (
                <>
                  <div className="cad-campo">
                    {rotulo('fantasia', 'Nome fantasia')}
                    <input id={`${id}-fantasia`} value={dados.nomeFantasia} onChange={(e) => definir('nomeFantasia', e.target.value)} maxLength={200} />
                  </div>
                  <div className="cad-campo">
                    {rotulo('ie', 'Inscrição estadual')}
                    <input
                      id={`${id}-ie`}
                      value={dados.inscricaoEstadual}
                      onChange={(e) => definir('inscricaoEstadual', e.target.value)}
                      maxLength={20}
                      placeholder="Número ou ISENTO"
                    />
                  </div>
                </>
              )}
            </div>
            </div>
            )}

            <div className="cliente__secao">
            <h3 className="cliente__secao-titulo">Classificação</h3>
            {/* Grupo de ORIGEM e, ao lado, a observação (usuário, 09/11/2026: ocupar menos espaço). A antiga
                "Origem" (com loja / PA) saiu em 11/11/2026: loja e PA da Credi ficam na produção (canal). */}
            <div className="cliente__classif">
              <div className="cliente__classif-campos">
              <div className="cad-campo">
                {rotulo('grupo', 'Grupo de origem')}
                <select id={`${id}-grupo`} value={dados.grupoClienteId} onChange={(e) => definir('grupoClienteId', e.target.value)}>
                  {opcoes?.gruposCliente.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                      {g.padrao ? ' (padrão)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              {/* Especial (usuário, 11/11/2026): marcado uma vez, fica para sempre (não desmarca), com o
                  motivo — que vai para o histórico do cliente (aba Atendimento). */}
              {marcacoes?.especial ? (
                <div className="cliente__especial">
                  <label className="cad-checkbox" title="Cliente Especial não pode ser desmarcado">
                    <input type="checkbox" checked disabled />
                    Cliente especial
                  </label>
                  <small className="texto-discreto">
                    {marcacoes.especialEm ? `Desde ${new Date(marcacoes.especialEm).toLocaleDateString('pt-BR')}` : 'Marcado'}
                    {marcacoes.especialPor ? ` · ${marcacoes.especialPor}` : ''}: {marcacoes.especialMotivo}
                  </small>
                </div>
              ) : (
                <div className="cliente__especial">
                  <label className="cad-checkbox" title="Depois de salvo, não pode ser desmarcado">
                    <input type="checkbox" checked={dados.especial} onChange={(e) => definir('especial', e.target.checked)} />
                    Cliente especial
                  </label>
                  {dados.especial && (
                    <div className="cad-campo">
                      {rotulo('especial-motivo', 'Motivo', true)}
                      <textarea
                        id={`${id}-especial-motivo`}
                        rows={2}
                        maxLength={1000}
                        value={dados.especialMotivo}
                        onChange={(e) => definir('especialMotivo', e.target.value)}
                        placeholder="Por que este cliente é especial (fica no histórico; depois de salvo não pode ser desmarcado)"
                      />
                    </div>
                  )}
                </div>
              )}
              </div>
              <div className="cad-campo cliente__classif-obs">
                {rotulo('observacao', 'Observação')}
                <textarea
                  id={`${id}-observacao`}
                  rows={3}
                  maxLength={2000}
                  value={dados.observacao}
                  onChange={(e) => definir('observacao', e.target.value)}
                  placeholder="Anotações internas sobre o cliente (não aparece para ele)"
                />
                <small className="cad-campo__ajuda cliente__contador">{dados.observacao.length}/2000</small>
              </div>
            </div>
            </div>
            {/* Ocorrências (cliente Especial): só de cliente já cadastrado (usuário, 10/11/2026). */}
            {marcacoes && alvoId !== null && !fichaCli && <OcorrenciasCliente clienteId={alvoId} m={marcacoes} apolices={apolicesCli} aoMudar={setMarcacoes} />}
          </section>

          {/* ─── 2. Contato ─── */}
          <section className="cliente__painel" role="tabpanel" id={`${id}-p1`} aria-labelledby={`${id}-t1`} hidden={passo !== 1}>
            {tipo === 'PJ' && (
              <div className="cliente__secao">
                <h3 className="cliente__secao-titulo">Pessoa de contato</h3>
                <div className="cliente__grade">
                  <div className="cad-campo cliente__span2">
                    {rotulo('responsavel', 'Responsável na empresa')}
                    <input
                      id={`${id}-responsavel`}
                      value={dados.responsavel}
                      onChange={(e) => definir('responsavel', e.target.value)}
                      maxLength={150}
                      placeholder="Com quem falar (nome e cargo)"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="cliente__secao">
              <div className="cliente__secao-cabeca">
                <h3 className="cliente__secao-titulo">
                  Telefones<span className="cad-campo__obrigatorio" aria-hidden="true"> *</span> <span className="cliente__qtd">{dados.telefones.length}</span>
                </h3>
                <button
                  type="button"
                  className="botao botao--discreto cliente__adicionar"
                  onClick={() => {
                    setNovoItem('tel');
                    definir('telefones', [...dados.telefones, { tipo: 'celular', numero: '', whatsapp: false, principal: dados.telefones.length === 0 }]);
                  }}
                >
                  + Adicionar telefone
                </button>
              </div>
              {dados.telefones.length === 0 ? (
                <p className="cliente__vazio">Nenhum telefone. Use “+ Adicionar telefone”.</p>
              ) : (
                <ul className="cliente__itens">
                  {dados.telefones.map((t, i) => (
                    <li className={`cliente__item${t.principal ? ' cliente__item--principal' : ''}`} key={i}>
                      <select aria-label={`Tipo do telefone ${i + 1}`} value={t.tipo} onChange={(e) => alterarTelefone(i, { tipo: e.target.value })}>
                        {TIPOS_TELEFONE.map(([v, r]) => (
                          <option key={v} value={v}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Telefone ${i + 1}`}
                        value={t.numero}
                        onChange={(e) => alterarTelefone(i, { numero: mascaraTelefone(e.target.value) })}
                        inputMode="tel"
                        placeholder="(00) 00000-0000"
                        autoComplete="off"
                        autoFocus={novoItem === 'tel' && i === dados.telefones.length - 1}
                      />
                      <label className={`cliente__chip${t.whatsapp ? ' cliente__chip--whats' : ''}`} title="Este número tem WhatsApp">
                        <input type="checkbox" checked={t.whatsapp} onChange={(e) => alterarTelefone(i, { whatsapp: e.target.checked })} />
                        WhatsApp
                      </label>
                      <label className={`cliente__chip${t.principal ? ' cliente__chip--principal' : ''}`} title="Telefone principal (o primeiro a ser usado)">
                        <input type="radio" name={`${id}-tel-principal`} checked={t.principal} onChange={() => alterarTelefone(i, { principal: true })} />
                        {t.principal ? '★ Principal' : 'Principal'}
                      </label>
                      <button type="button" className="cliente__remover" onClick={() => removerTelefone(i)} aria-label={`Remover telefone ${i + 1}`} title="Remover">
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="cliente__secao">
              <div className="cliente__secao-cabeca">
                <h3 className="cliente__secao-titulo">
                  E-mails <span className="cliente__qtd">{dados.emails.length}</span>
                </h3>
                <button
                  type="button"
                  className="botao botao--discreto cliente__adicionar"
                  onClick={() => {
                    setNovoItem('email');
                    definir('emails', [...dados.emails, { email: '', principal: dados.emails.length === 0 }]);
                  }}
                >
                  + Adicionar e-mail
                </button>
              </div>
              {dados.emails.length === 0 ? (
                <p className="cliente__vazio">Nenhum e-mail. Use “+ Adicionar e-mail”.</p>
              ) : (
                <ul className="cliente__itens">
                  {dados.emails.map((m, i) => (
                    <li className={`cliente__item cliente__item--email${m.principal ? ' cliente__item--principal' : ''}`} key={i}>
                      <input
                        aria-label={`E-mail ${i + 1}`}
                        type="email"
                        value={m.email}
                        onChange={(e) => alterarEmail(i, { email: e.target.value })}
                        placeholder="nome@exemplo.com.br"
                        autoComplete="off"
                        maxLength={200}
                        autoFocus={novoItem === 'email' && i === dados.emails.length - 1}
                      />
                      <label className={`cliente__chip${m.principal ? ' cliente__chip--principal' : ''}`} title="E-mail principal (o primeiro a ser usado)">
                        <input type="radio" name={`${id}-email-principal`} checked={m.principal} onChange={() => alterarEmail(i, { principal: true })} />
                        {m.principal ? '★ Principal' : 'Principal'}
                      </label>
                      <button type="button" className="cliente__remover" onClick={() => removerEmail(i)} aria-label={`Remover e-mail ${i + 1}`} title="Remover">
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* ─── 3. Endereço ─── */}
          <section className="cliente__painel" role="tabpanel" id={`${id}-p2`} aria-labelledby={`${id}-t2`} hidden={passo !== 2}>
            <div className="cliente__secao cliente__cep">
              <div className="cad-campo">
                {rotulo('cep', 'CEP', true)}
                <input
                  id={`${id}-cep`}
                  value={en.cep}
                  onChange={(e) => aoDigitarCep(e.target.value)}
                  inputMode="numeric"
                  maxLength={9}
                  placeholder="00000-000"
                  autoComplete="off"
                />
              </div>
              <div className="cliente__status-cep">
                {status(cep) ?? (
                  <small className="cad-campo__ajuda">
                    Com o CEP, rua, bairro e cidade são preenchidos e validados sozinhos.{' '}
                    <a href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noreferrer">
                      Não sei o CEP
                    </a>
                  </small>
                )}
                {enderecoResumo && (
                  <div className="cliente__resumo" aria-live="polite">
                    <span className="cliente__resumo-rotulo">Como vai ficar</span>
                    {enderecoResumo}
                  </div>
                )}
              </div>
            </div>

            <div className="cliente__secao">
            <h3 className="cliente__secao-titulo">Endereço{cepTravou && <span className="cad-campo__auto"> · cidade e estado vieram do CEP</span>}</h3>
            <div className="cliente__grade cliente__grade--12">
              <div className="cad-campo cliente__c4">
                {rotulo('estado', 'Estado', true)}
                <select
                  id={`${id}-estado`}
                  value={en.estadoId}
                  onChange={(e) => definirEndereco({ estadoId: e.target.value, municipioId: '', logradouroId: null })}
                  disabled={cepTravou}
                >
                  <option value="">Selecione…</option>
                  {opcoes?.estados.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.sigla} — {e.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="cad-campo cliente__c8">
                {rotulo('municipio', 'Município', true)}
                <select
                  id={`${id}-municipio`}
                  value={en.municipioId}
                  onChange={(e) => definirEndereco({ municipioId: e.target.value, logradouroId: null })}
                  disabled={cepTravou || !en.estadoId}
                >
                  <option value="">{en.estadoId ? 'Selecione…' : '— escolha o estado —'}</option>
                  {municipios.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div className="cad-campo cliente__c2">
                {rotulo('tipo-log', 'Tipo')}
                <select id={`${id}-tipo-log`} value={en.tipo} onChange={(e) => editarRua({ tipo: e.target.value })}>
                  {(opcoes?.tiposLogradouro ?? ['Rua']).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="cad-campo cliente__c6">
                {rotulo('logradouro', 'Logradouro', true)}
                <input id={`${id}-logradouro`} value={en.logradouro} onChange={(e) => editarRua({ logradouro: e.target.value })} maxLength={150} autoComplete="off" />
              </div>
              {/* Número e complemento: fora da tela (cotação não precisa); seguem no banco. */}
              <div className="cad-campo cliente__c4">
                {rotulo('bairro', 'Bairro', true)}
                <input id={`${id}-bairro`} value={en.bairro} onChange={(e) => editarRua({ bairro: e.target.value })} maxLength={100} />
              </div>
            </div>
            </div>
          </section>

          {/* ─── 4. Cotação: tipo › um ramo › grupo + loja/PA (veículo) › produtor (não aparece na ficha) ─── */}
          {!fichaCli && (
          <section className="cliente__painel" role="tabpanel" id={`${id}-p3`} aria-labelledby={`${id}-t3`} hidden={passo !== 3}>
            {/^credi$/i.test(opcoes?.gruposCliente.find((g) => String(g.id) === dados.grupoClienteId)?.nome ?? '') && (
              <p className="alerta alerta--aviso" role="note">
                Cliente da Credi: a corretora atende, mas não pode vender outros seguros ou serviços para ele. A renovação do que já existe segue pelo quadro &quot;A renovar&quot;.
              </p>
            )}
            {existentes.length > 0 && (
              <div className="cliente__existentes">
                <h3 className="cliente__titulo">Cotações do cliente</h3>
                <table className="tabela">
                  <thead>
                    <tr>
                      <th>Nº</th>
                      <th>Data</th>
                      <th>Ramo</th>
                      <th>Tipo</th>
                      <th>Status</th>
                      <th>Responsável</th>
                      <th aria-label="Ações" />
                    </tr>
                  </thead>
                  <tbody>
                    {existentes.map((c) => (
                      <tr key={c.id}>
                        <td>{c.id}</td>
                        <td>{c.data.split('-').reverse().join('/')}</td>
                        <td>{c.ramo}</td>
                        <td>{c.tipo}</td>
                        <td>{c.status}</td>
                        <td>{c.responsavel}</td>
                        <td>
                          <button type="button" className="botao botao--discreto" onClick={() => setValores({ ids: [c.id], depois: 'voltar' })}>
                            {c.status === 'Em andamento' || c.status === 'Aguardando retorno' ? 'Valores' : 'Ver valores'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="cliente__secao">
              <h3 className="cliente__secao-titulo">Nova cotação</h3>
              {!opcoes?.podeCotar ? (
                <p className="alerta alerta--aviso">Seu perfil não tem permissão para abrir cotações.{cotando ? '' : ' O cliente será salvo sem cotação.'}</p>
              ) : (
                <>
                  {/* 1. Tipo de seguro: antes do ramo */}
                  <div className="cliente__cot-linha">
                    <span className="cliente__cot-rotulo">
                      Tipo de seguro <span className="cad-campo__obrigatorio">*</span>
                    </span>
                    <div className="cliente__filtro" role="radiogroup" aria-label="Tipo de seguro">
                      {opcoes.tiposSeguro.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={nova.tipoSeguroId === String(t.id)}
                          className={nova.tipoSeguroId === String(t.id) ? 'cliente__filtro--ativo' : ''}
                          onClick={() => alterarNova({ tipoSeguroId: String(t.id), apoliceRenovadaId: '' })}
                        >
                          {t.nome}
                        </button>
                      ))}
                    </div>
                    {!cotando && (nova.tipoSeguroId || nova.ramoId) && (
                      <button type="button" className="cot__link" onClick={() => setNova(cotacaoVazia(opcoes.meuProdutor))}>
                        não abrir cotação
                      </button>
                    )}
                  </div>

                  {/* 2. Ramo: um por vez */}
                  {!nova.tipoSeguroId ? (
                    <p className="cad-campo__ajuda">Escolha o tipo de seguro para liberar os ramos.{cotando ? '' : ' Sem cotação, o cliente é salvo só com o cadastro.'}</p>
                  ) : ramoSel ? (
                    <div className="cliente__cot-linha">
                      <span className="cliente__cot-rotulo">Ramo</span>
                      <strong>{ramoSel.nome}</strong>
                      {emAndamento(ramoSel.id) && <small className="cliente__aviso-ramo">já existe cotação em andamento deste ramo</small>}
                      <button type="button" className="cot__link" onClick={() => escolherRamo('')}>
                        trocar ramo
                      </button>
                    </div>
                  ) : opcoes.ramos.length === 0 ? (
                    <p className="alerta alerta--aviso">Nenhum ramo cadastrado. Cadastre em Configurações › Seguradoras › Ramos.</p>
                  ) : (
                    <>
                      <div className="cliente__ramos-barra">
                        <div className="cliente__busca">
                          <svg viewBox="0 0 20 20" aria-hidden="true">
                            <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                            <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                          </svg>
                          <input
                            type="search"
                            aria-label="Buscar ramo"
                            placeholder="Buscar o ramo pelo nome ou descrição…"
                            value={buscaRamo}
                            onChange={(e) => setBuscaRamo(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter') return;
                              // Enter não avança a etapa: com um só resultado, escolhe ele.
                              e.preventDefault();
                              if (ramosVisiveis.length === 1) escolherRamo(String(ramosVisiveis[0]!.id));
                            }}
                            autoComplete="off"
                          />
                          {buscaRamo && (
                            <button type="button" className="cliente__busca-limpar" onClick={() => setBuscaRamo('')} aria-label="Limpar busca" title="Limpar busca">
                              ×
                            </button>
                          )}
                        </div>
                      </div>
                      {ramosVisiveis.length === 0 ? (
                        <p className="cliente__vazio">Nenhum ramo encontrado para “{buscaRamo}”.</p>
                      ) : (
                        <div className="cliente__ramos" role="radiogroup" aria-label="Ramo a cotar">
                          {ramosVisiveis.map((r) => (
                            <label key={r.id} className="cliente__ramo">
                              <input type="radio" name={`${id}-ramo`} checked={false} onChange={() => escolherRamo(String(r.id))} />
                              <span>
                                <strong>{r.nome}</strong>
                                {r.descricao && <small>{r.descricao}</small>}
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* Renovação: referência à apólice anterior (usuário, 25/11/2026) */}
                  {nova.tipoSeguroId && ramoSel && renovacao && (
                    <div className="cliente__cot-linha">
                      <label className="cliente__cot-rotulo" htmlFor={`${id}-cot-anterior`}>
                        Apólice anterior {apolicesRenovaveis.length > 0 && <span className="cad-campo__obrigatorio">*</span>}
                      </label>
                      {apolicesRenovaveis.length === 0 ? (
                        <small className="cad-campo__ajuda">
                          O cliente não tem apólice de {ramoSel.nome} no sistema: a renovação abre sem a apólice anterior.
                        </small>
                      ) : (
                        <select
                          id={`${id}-cot-anterior`}
                          className="cliente__cot-select"
                          value={nova.apoliceRenovadaId}
                          onChange={(e) => alterarNova({ apoliceRenovadaId: e.target.value })}
                        >
                          <option value="">Escolha a apólice que está sendo renovada…</option>
                          {apolicesRenovaveis.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.rotulo.split(' · ')[0]} · {a.seguradora} · vence {a.fim.split('-').reverse().join('/')} · {a.status}
                            </option>
                          ))}
                          <option value="fora">Não está no sistema (renovação de outra corretora)</option>
                        </select>
                      )}
                    </div>
                  )}
                  {/* 3. Grupo + loja / PA (ramo com veículo), produtor, observação e seguradoras */}
                  {ramoSel && (
                    <div className="cliente__grade">
                      {ramoSel.veiculo && (
                        <div className="cad-campo">
                          {rotulo('cot-grupo', 'Grupo de produção', true)}
                          <select id={`${id}-cot-grupo`} value={nova.grupoId} onChange={(e) => escolherGrupo(e.target.value)}>
                            <option value="">Selecione…</option>
                            {opcoes.gruposProducao.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.nome}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {grupoSel?.exige && (
                        <div className="cad-campo">
                          {rotulo('cot-local', grupoSel.exige === 'pa' ? 'PA da Credi' : 'Loja', true)}
                          <select id={`${id}-cot-local`} value={nova.localId} onChange={(e) => alterarNova({ localId: e.target.value })}>
                            <option value="">{grupoSel.exige === 'pa' && opcoes.pas.length === 0 ? 'Nenhum PA cadastrado' : 'Selecione…'}</option>
                            {(grupoSel.exige === 'pa' ? opcoes.pas : opcoes.lojas).map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.nome}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="cad-campo">
                        {rotulo('cot-produtor', produtorDeLoja ? 'Produtor de loja' : 'Produtor', true)}
                        {produtorTravado ? (
                          opcoes.meuProdutor ? (
                            <input id={`${id}-cot-produtor`} value={opcoes.meuProdutorNome ?? ''} readOnly disabled title="O produtor é quem está operando o sistema" />
                          ) : (
                            <small className="cad-campo__ajuda cad-campo__ajuda--erro">Seu usuário não está ligado a um funcionário (Configurações › Funcionários, mesmo e-mail do login).</small>
                          )
                        ) : (
                        <select id={`${id}-cot-produtor`} value={nova.produtor} onChange={(e) => alterarNova({ produtor: e.target.value })}>
                          <option value="">Quem está efetivando…</option>
                          {produtorDeLoja ? (
                            <>
                              {nova.localId && (
                                <optgroup label="Da loja escolhida">
                                  {opcoes.produtoresLoja.filter((p) => String(p.lojaId) === nova.localId).map((p) => (
                                    <option key={p.chave} value={p.chave}>
                                      {p.nome}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label={nova.localId ? 'Outras lojas' : 'Produtores de loja'}>
                                {opcoes.produtoresLoja.filter((p) => !nova.localId || String(p.lojaId) !== nova.localId).map((p) => (
                                  <option key={p.chave} value={p.chave}>
                                    {p.nome}
                                    {p.loja ? ` · ${p.loja}` : ''}
                                  </option>
                                ))}
                              </optgroup>
                            </>
                          ) : (
                            opcoes.funcionarios.map((p) => (
                              <option key={p.chave} value={p.chave}>
                                {p.nome}
                              </option>
                            ))
                          )}
                        </select>
                        )}
                      </div>
                      <div className={`cad-campo ${!ramoSel.veiculo ? 'cliente__span2' : grupoSel?.exige ? 'cliente__span3' : ''}`}>
                        {rotulo('cot-obs', 'Observação da cotação')}
                        <input id={`${id}-cot-obs`} value={nova.observacao} onChange={(e) => alterarNova({ observacao: e.target.value })} maxLength={2000} />
                      </div>
                      {semCotacao ? (
                        <p className="alerta alerta--aviso cliente__span3" role="note">
                          <strong>{grupoSel?.nome}</strong> não abre cotação: ao salvar, o cliente é cadastrado e vai para <strong>Pendências de importação</strong>.
                        </p>
                      ) : (
                      <fieldset className="cad-campo cliente__span3">
                        <legend>Seguradoras a cotar</legend>
                        {/* Só as seguradoras que operam este ramo (Configurações › Seguradoras › Ramos que opera). */}
                        {!opcoes.seguradoras.some((s) => s.ramos.includes(ramoSel.id)) ? (
                          <small className="cad-campo__ajuda">
                            Nenhuma seguradora habilitada para {ramoSel.nome} (Configurações › Seguradoras › Ramos que opera). A cotação abre assim mesmo e as seguradoras entram depois.
                          </small>
                        ) : (
                          <div className="cad-multi">
                            {opcoes.seguradoras.filter((s) => s.ramos.includes(ramoSel.id)).map((s) => (
                              <label key={s.id} className="cad-checkbox">
                                <input
                                  type="checkbox"
                                  checked={nova.seguradoras.includes(s.id)}
                                  onChange={(e) => alterarNova({ seguradoras: e.target.checked ? [...nova.seguradoras, s.id] : nova.seguradoras.filter((x) => x !== s.id) })}
                                />
                                {s.nome}
                              </label>
                            ))}
                          </div>
                        )}
                      </fieldset>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
          )}

          {/* ─── Ficha do cliente cadastrado: Apólices, Financeiro, Atendimento (seção escolhida no menu lateral) ─── */}
          {fichaCli && clienteId !== null && (
            <>
              <section className="cliente__painel" role="tabpanel" id={`${id}-p3`} hidden={passo !== 3}>
                {apoliceAberta !== null && ficha?.apolices.some((a) => a.id === apoliceAberta) ? (
                  <DetalheApolice apolice={ficha.apolices.find((a) => a.id === apoliceAberta)!} parcelas={financeiro.parcelas} />
                ) : (
                  <AbaApolices ficha={ficha} filtro={filtroApolice} aoNovaCotacao={opcoes?.podeCotar ? iniciarCotacao : undefined} aoAbrir={setApoliceAberta} />
                )}
              </section>
              <section className="cliente__painel" role="tabpanel" id={`${id}-p4`} hidden={passo !== 4}>
                {secaoFin === 'recebidas' ? (
                  <AbaFinanceiro parcelas={financeiro.parcelas} erro={financeiro.erro} />
                ) : (
                  <SecaoPendentes
                    ficha={ficha}
                    parcelas={financeiro.parcelas}
                    aoAbrir={(apoliceId) => {
                      setApoliceAberta(apoliceId);
                      setPasso(3);
                    }}
                  />
                )}
              </section>
              <section className="cliente__painel" role="tabpanel" id={`${id}-p5`} hidden={passo !== 5}>
                {secaoAtd === 'historico' && (
                  <AbaAtendimento clienteId={clienteId} ficha={ficha} aoMudar={setFicha} podeRegistrar={!!permissaoPessoa?.editar} />
                )}
                {secaoAtd === 'sinistros' && <SecaoSinistros ficha={ficha} />}
                {secaoAtd === 'ocorrencias' &&
                  (marcacoes ? (
                    <OcorrenciasCliente clienteId={clienteId} m={marcacoes} apolices={apolicesCli} aoMudar={setMarcacoes} />
                  ) : (
                    <p className="texto-discreto">Carregando…</p>
                  ))}
              </section>
            </>
          )}
          </div>
          </div>

          <div className="cliente__rodape">
            {erro && (
              <p className="alerta alerta--erro cliente__erro" role="alert" aria-live="assertive">
                {erro}
              </p>
            )}
            <div className="cad-acoes-form">
              <span className="cad-acoes-form__dica">
                {fichaCli ? '' : `Etapa ${passo + 1} de ${abas.length} · `}<span className="cad-campo__obrigatorio">*</span> obrigatório
              </span>
              <button type="button" className="botao botao--discreto" onClick={fechar} disabled={salvando}>
                Cancelar
              </button>
              {cotarAqui && (
                <button type="button" className="botao botao--discreto" onClick={voltarAFicha} disabled={salvando}>
                  Voltar à ficha
                </button>
              )}
              {passo > 0 && !fichaCli && !cotarAqui && (
                <button type="button" className="botao botao--discreto" onClick={() => irPara(passo - 1)} disabled={salvando}>
                  Voltar
                </button>
              )}
              {passo < ultimaAba && !fichaCli && (
                // No cadastro novo, Próximo é o submit: Enter num campo avança (enviar() decide).
                <button
                  type={passoAPasso ? 'submit' : 'button'}
                  className={`botao ${passoAPasso ? 'botao--primario' : 'botao--discreto'}`}
                  onClick={passoAPasso ? undefined : () => irPara(passo + 1)}
                  disabled={salvando}
                >
                  Próximo
                </button>
              )}
              {(!passoAPasso || passo === ULTIMO) && (
                <button type="submit" className="botao botao--primario" disabled={salvando || docBloqueia || carregando}>
                  {salvando ? 'Salvando…' : semCotacao ? 'Salvar e enviar p/ importação' : cotando ? 'Salvar e abrir cotação' : 'Salvar'}
                </button>
              )}
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
