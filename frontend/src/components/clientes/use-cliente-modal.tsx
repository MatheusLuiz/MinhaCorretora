'use client';

/** Janela do cliente: estado, efeitos e ações (useClienteModal). O desenho fica em ModalCliente.tsx e nos painéis. */
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { type Marcacoes } from '@/components/clientes/OcorrenciasCliente';
import { useFinanceiroCliente, type Ficha } from '@/components/clientes/FichaCliente';
import { usePermissaoTela } from '@/lib/permissoes-cliente';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { mascaraCep, normalizar, soDigitos } from '@/lib/texto';
import {
  type Opcoes,
  type NovaCotacao,
  cotacaoVazia,
  type CotacaoExistente,
  PASSOS,
  ULTIMO,
  ABAS_FICHA,
  type Telefone,
  type Email,
  type Endereco,
  type Dados,
  type ClienteApi,
  type RespostaDocumento,
  type RespostaCep,
  type Situacao,
  vazio,
  mascaraDocumento,
  mascaraTelefone,
  tipoDoDocumento,
  ENDERECO_VAZIO,
} from './cliente-dados';

export interface Props {
  aberto: boolean;
  aoFechar: () => void;
  /** Editar um cliente existente (sem = novo). */
  clienteId?: number | null;
  /** Chamado após salvar (ex.: atualizar uma lista). */
  aoSalvar?: (cliente: ClienteApi) => void;
  /** 'cotacao' = "+ Nova cotação": cliente existente é carregado pelo CPF/CNPJ e o fim é abrir a cotação. */
  modo?: 'cliente' | 'cotacao';
}

/** Estado, efeitos e ações de ModalCliente (o componente só desenha). */
export function useClienteModal({ aberto, aoFechar, clienteId = null, aoSalvar, modo = 'cliente' }: Props) {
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
  /** Cotação aberta na seção Cotações da aba Seguros (14/12/2026): mostra o que foi feito nela */
  const [cotacaoAberta, setCotacaoAberta] = useState<number | null>(null);
  const paineisRef = useRef<HTMLDivElement>(null);
  // Trocar de aba, seção ou apólice sempre começa do topo (abrir pela Pendentes vinha rolado no meio).
  useEffect(() => {
    paineisRef.current?.scrollTo({ top: 0 });
  }, [passo, apoliceAberta, cotacaoAberta, secaoFin, secaoAtd, filtroApolice]);
  const financeiro = useFinanceiroCliente(aberto && fichaCli ? clienteId : null);

  const termo = normalizar(buscaRamo.trim());
  const ramosVisiveis = (opcoes?.ramos ?? []).filter((r) => !termo || normalizar(`${r.nome} ${r.descricao ?? ''}`).includes(termo));

  /** Endereço numa linha, como vai ficar salvo (só quando já tem rua). */
  const enderecoResumo = (() => {
    const e = dados.endereco;
    if (!e.logradouro.trim()) return null;
    const cidade = municipios.find((m) => String(m.id) === e.municipioId)?.nome;
    const uf = opcoes?.estados.find((x) => String(x.id) === e.estadoId)?.sigla;
    return [`${e.tipo} ${e.logradouro.trim()}`, e.bairro.trim(), cidade && uf ? `${cidade}/${uf}` : (cidade ?? uf), e.cep ? `CEP ${e.cep}` : '']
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
    setCotacaoAberta(null);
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
        if (produtorTravado && !opcoes?.meuProdutor)
          return 'Seu usuário não está ligado a um funcionário, então não dá para preencher o produtor. Peça para cadastrar você em Configurações › Funcionários (com o mesmo e-mail do login).';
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
    setNova((n) => ({
      ...n,
      ramoId,
      grupoId: '',
      localId: '',
      seguradoras: [],
      apoliceRenovadaId: '',
      produtor: n.produtor.startsWith('f') ? n.produtor : (opcoes?.meuProdutor ?? ''),
    }));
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
        setDoc({
          situacao: c.situacao && c.situacao !== 'ATIVA' ? 'aviso' : 'ok',
          mensagem: `CNPJ encontrado na Receita${situacao}. Dados preenchidos — confira.`,
        });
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
        setDoc({
          situacao: c.situacao && c.situacao !== 'ATIVA' ? 'aviso' : 'ok',
          mensagem: `Consultado agora na Receita${c.situacao ? ` · situação ${c.situacao}` : ''}.`,
        });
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
      {obrigatorio && (
        <span className="cad-campo__obrigatorio" aria-hidden="true">
          {' '}
          *
        </span>
      )}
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

  return {
    aberto,
    aoFechar,
    clienteId,
    aoSalvar,
    modo,
    id,
    router,
    opcoes,
    setOpcoes,
    dados,
    setDados,
    tipoFixo,
    setTipoFixo,
    doc,
    setDoc,
    docBloqueia,
    setDocBloqueia,
    cep,
    setCep,
    cepTravou,
    setCepTravou,
    razaoTravada,
    setRazaoTravada,
    revalidando,
    setRevalidando,
    situacao,
    setSituacao,
    marcacoes,
    setMarcacoes,
    apolicesCli,
    setApolicesCli,
    municipios,
    setMunicipios,
    erro,
    setErro,
    salvando,
    setSalvando,
    carregando,
    setCarregando,
    salvo,
    setSalvo,
    pendenciaDe,
    setPendenciaDe,
    passo,
    setPasso,
    ficha,
    setFicha,
    permissaoPessoa,
    nova,
    setNova,
    existentes,
    setExistentes,
    valores,
    setValores,
    buscaRamo,
    setBuscaRamo,
    novoItem,
    setNovoItem,
    achadoId,
    setAchadoId,
    temporizadorDoc,
    temporizadorCep,
    tipo,
    cotarAqui,
    setCotarAqui,
    cotando,
    alvoId,
    editando,
    passoAPasso,
    nomeTravado,
    fichaCli,
    abas,
    ultimaAba,
    filtroApolice,
    setFiltroApolice,
    secaoAtd,
    setSecaoAtd,
    secaoFin,
    setSecaoFin,
    apoliceAberta,
    setApoliceAberta,
    cotacaoAberta,
    setCotacaoAberta,
    paineisRef,
    financeiro,
    termo,
    ramosVisiveis,
    enderecoResumo,
    aplicarCliente,
    estadoId,
    fechar,
    problemaDoPasso,
    irPara,
    emAndamento,
    ramoSel,
    renovacao,
    apolicesRenovaveis,
    grupoSel,
    produtorDeLoja,
    semCotacao,
    produtorTravado,
    alterarNova,
    escolherGrupo,
    escolherRamo,
    definir,
    definirEndereco,
    aoDigitarDocumento,
    consultarDocumento,
    revalidarCnpj,
    preencherPeloCnpj,
    aoDigitarCep,
    consultarCep,
    editarRua,
    alterarTelefone,
    removerTelefone,
    alterarEmail,
    removerEmail,
    iniciarCotacao,
    voltarAFicha,
    enviar,
    cadastrarOutro,
    status,
    rotulo,
    titulo,
    descricao,
  };
}

export type ContextoModalCliente = ReturnType<typeof useClienteModal>;
