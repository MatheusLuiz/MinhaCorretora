'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Configurações › Importação › Importar dados (usuário, 11/11/2026).
 * Envia os relatórios do mês (Quiver: Análise de Produção — obrigatório; Teleport: Produção Geral),
 * o sistema reconhece o MODELO de cada arquivo, Simula (não grava) e Importa. A importação roda em
 * segundo plano no backend; a tela acompanha o andamento. Embaixo, o histórico.
 */

interface Analise {
  nome: string;
  tamanho: number;
  modelo: string | null;
  sistema: 'quiver' | 'teleport' | null;
  linhas: number;
  meses: { mes: string; linhas: number }[];
  faltam: string[];
  erro: string | null;
}

interface Numeros {
  apolices: number;
  quiver: number;
  soTeleport: number;
  teleportCasadas: number;
  teleport: number;
  clientes: number;
  rejeitados: number;
  canceladas: number;
  pendentes: number;
}

interface Resultado {
  mes: string;
  simulacao: boolean;
  numeros: Numeros;
  gravado: Record<string, number> | null;
  relatorio: string[];
}

interface ArquivoRegistro {
  nome: string;
  modelo: string | null;
  sistema: 'quiver' | 'teleport' | null;
  linhas?: number;
  /** Não foi enviado nesta importação: é o último guardado do mês (16/11/2026). */
  reaproveitado?: boolean;
  importado_em?: string;
}

interface Modelo {
  id: number;
  nome: string;
  /** quiver | teleport | seg_<id> (seguradora, 24/11/2026) */
  sistema: string;
  sistemaNome: string;
  tipo: 'producao' | 'comissao';
  /** Comissão: o modelo já tem as colunas definidas (o importador da seguradora existe). */
  configurado: boolean;
  descricao: string | null;
  instrucoes: string | null;
}

/** Relatório de comissão enviado (fica guardado até o modelo da seguradora ser configurado). */
interface EnvioComissao {
  id: number;
  nome: string;
  tamanho: number;
  situacao: 'aguardando' | 'importado' | 'descartado';
  observacao: string | null;
  enviado_em: string;
  seguradora: string;
  usuario: string;
}

const SITUACAO_ENVIO = { aguardando: 'Aguardando configuração', importado: 'Importado', descartado: 'Descartado' } as const;

/** Último relatório importado (gravado) de cada sistema, por mês. */
type Guardados = Record<string, Partial<Record<'quiver' | 'teleport', { nome: string; linhas: number; criado_em: string; usuario: string }>>>;

interface Final {
  id: number | null;
  mes: string;
  simular: boolean;
  arquivos: ArquivoRegistro[];
  segundos: number;
  resultado: Resultado | null;
  erro: string | null;
}

interface Andamento {
  andamento: boolean;
  mes?: string;
  simular?: boolean;
  segundos?: number;
  meu?: boolean;
  arquivos?: ArquivoRegistro[];
  progresso?: { etapa: string; feito?: number; total?: number } | null;
  ultimo?: Final | null;
}

interface ItemHistorico {
  id: number;
  mes: string;
  simulacao: boolean;
  situacao: 'concluida' | 'erro';
  arquivos: ArquivoRegistro[];
  numeros: Numeros | null;
  gravado: Record<string, number> | null;
  erro: string | null;
  duracao_ms: number | null;
  criado_em: string;
  usuario: string;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
const tamanho = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.round(b / 1024)} KB`);
const dataHora = (s: string) => new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const NOME_SISTEMA = { quiver: 'Quiver', teleport: 'Teleport' } as const;

/** Etiquetas "Quiver" / "Teleport" dos modelos usados (sem repetir). */
function Modelos({ arquivos }: { arquivos: ArquivoRegistro[] }): React.JSX.Element {
  // Só os relatórios ENVIADOS naquela importação; o reaproveitado aparece no título (mouse em cima).
  const usados = (['quiver', 'teleport'] as const).filter((s) => arquivos.some((a) => a.sistema === s && !a.reaproveitado));
  const reaproveitados = arquivos.filter((a) => a.reaproveitado);
  if (!usados.length) return <span className="texto-discreto">—</span>;
  return (
    <span className="importacao__modelos">
      {usados.map((s) => (
        <span
          key={s}
          className={`importacao__modelo importacao__modelo--${s}`}
          title={[
            ...arquivos.filter((a) => a.sistema === s && !a.reaproveitado).map((a) => `${a.modelo ?? NOME_SISTEMA[s]}: ${a.nome}`),
            ...reaproveitados.map((a) => `Casado com o ${a.sistema ? NOME_SISTEMA[a.sistema] : ''} já importado: ${a.nome}`),
          ].join('\n')}
        >
          {NOME_SISTEMA[s]}
        </span>
      ))}
    </span>
  );
}

/** Arquivos com o modelo reconhecido e quantas linhas cada um tem. */
function ListaArquivos({ arquivos }: { arquivos: ArquivoRegistro[] }): React.JSX.Element {
  return (
    <ul className="importacao__lista-modal">
      {arquivos.map((a) => (
        <li key={a.nome}>
          {a.sistema ? <span className={`importacao__modelo importacao__modelo--${a.sistema}`}>{NOME_SISTEMA[a.sistema]}</span> : null}
          <span className="importacao__lista-nome" title={a.nome}>
            {a.modelo ?? a.nome}
            {a.reaproveitado && (
              <span className="importacao__ja-importado" title={`Não foi enviado agora: é o ${a.nome} importado${a.importado_em ? ` em ${dataHora(a.importado_em)}` : ''}`}>
                já importado{a.importado_em ? ` ${dataHora(a.importado_em)}` : ''}
              </span>
            )}
          </span>
          {a.linhas != null && <span className="texto-discreto">{formatarInteiro(a.linhas)} linhas</span>}
        </li>
      ))}
    </ul>
  );
}

function NumerosResultado({ resultado }: { resultado: Resultado }): React.JSX.Element {
  return (
    <div className="numeros numeros--compacto">
      <div className="numero">
        <span className="numero__rotulo">Apólices</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.apolices)}</strong>
        <span className="numero__nota">
          Quiver {formatarInteiro(resultado.numeros.quiver)} + Teleport {formatarInteiro(resultado.numeros.soTeleport)}
        </span>
      </div>
      <div className="numero">
        <span className="numero__rotulo">Teleport casadas</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.teleportCasadas)}</strong>
        <span className="numero__nota">de {formatarInteiro(resultado.numeros.teleport)}</span>
      </div>
      <div className="numero">
        <span className="numero__rotulo">Clientes</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.clientes)}</strong>
        <span className="numero__nota">{formatarInteiro(resultado.numeros.rejeitados)} rejeitados (CPF/CNPJ)</span>
      </div>
      <div className="numero">
        <span className="numero__rotulo">Canceladas</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.canceladas)}</strong>
        <span className="numero__nota">{formatarInteiro(resultado.numeros.pendentes)} pendentes</span>
      </div>
      {resultado.gravado && (
        <div className="numero">
          <span className="numero__rotulo">Gravadas</span>
          <strong className="numero__valor">{formatarInteiro(resultado.gravado.apolices ?? 0)}</strong>
          <span className="numero__nota">
            {formatarInteiro(resultado.gravado.puladas ?? 0)} já existiam
            {(resultado.gravado.pendenciasPagamento ?? 0) + (resultado.gravado.pendenciasVistoria ?? 0) > 0 &&
              ` · pendências: ${formatarInteiro(resultado.gravado.pendenciasPagamento ?? 0)} de 1º pagamento, ${formatarInteiro(resultado.gravado.pendenciasVistoria ?? 0)} de vistoria`}
          </span>
        </div>
      )}
      {resultado.gravado && ((resultado.gravado.completadas ?? 0) > 0 || (resultado.gravado.unificadas ?? 0) > 0) && (
        <div className="numero" title="Já gravadas: completadas só onde estava vazio (vendedor, loja, canal…). Unificadas: a do Quiver que já tinha entrado como só Teleport.">
          <span className="numero__rotulo">Completadas</span>
          <strong className="numero__valor">{formatarInteiro(resultado.gravado.completadas ?? 0)}</strong>
          <span className="numero__nota">
            {formatarInteiro(resultado.gravado.unificadas ?? 0)} unificadas
            {(resultado.gravado.vendedorMantido ?? 0) > 0 ? ` · ${formatarInteiro(resultado.gravado.vendedorMantido ?? 0)} vendedor mantido` : ''}
          </span>
        </div>
      )}
    </div>
  );
}

const duracao = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);

/** Conteúdo do arquivo em base64 (sem o prefixo data:). */
function base64(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => falha(new Error(`Não foi possível ler ${arquivo.name}.`));
    r.readAsDataURL(arquivo);
  });
}

export function PainelImportacao(): React.JSX.Element {
  const permissao = usePermissaoTela('importacao');
  const entrada = useRef<HTMLInputElement>(null);
  const [arquivos, setArquivos] = useState<{ nome: string; conteudo: string }[]>([]);
  const [analise, setAnalise] = useState<Analise[]>([]);
  const [guardados, setGuardados] = useState<Guardados>({});
  const [mes, setMes] = useState('');
  const [analisando, setAnalisando] = useState(false);
  const [andamento, setAndamento] = useState<Andamento | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  /** Modelos ativos; o usuário escolhe o sistema e o modelo ANTES do arquivo (16/11/2026). */
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [sistema, setSistema] = useState<string>('');
  /** Relatórios de comissão enviados (seguradoras) e o envio em curso. */
  const [enviosComissao, setEnviosComissao] = useState<EnvioComissao[] | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState<string | null>(null);
  const [modeloId, setModeloId] = useState<number | null>(null);
  const [historico, setHistorico] = useState<ItemHistorico[] | null>(null);
  const [aberto, setAberto] = useState<{ id: number; relatorio: string | null } | null>(null);
  /** Janela de andamento: aberta enquanto roda (o usuário pode fechar; a importação continua). */
  const [verAndamento, setVerAndamento] = useState(false);
  /** Janela de fim: sucesso ou erro da importação que esta tela acompanhou. */
  const [final, setFinal] = useState<Final | null>(null);

  const carregarHistorico = useCallback(() => {
    api<{ importacoes: ItemHistorico[] }>('/api/importacao')
      .then((r) => setHistorico(r.importacoes))
      .catch((e) => setErro(mensagemDeErro(e)));
    api<{ enviados: EnvioComissao[] }>('/api/importacao/comissao')
      .then((r) => setEnviosComissao(r.enviados))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  // Acompanha a importação em segundo plano (inclusive uma que já estava rodando ao abrir).
  const acompanhar = useCallback(() => {
    let parar = false;
    const passo = async () => {
      if (parar) return;
      try {
        const a = await api<Andamento>('/api/importacao/andamento');
        setAndamento(a);
        if (a.andamento) {
          setTimeout(() => void passo(), 2000);
          return;
        }
        setVerAndamento(false);
        if (a.ultimo) {
          if (a.ultimo.resultado) setResultado(a.ultimo.resultado);
          setFinal(a.ultimo);
        }
        carregarHistorico();
      } catch (e) {
        setErro(mensagemDeErro(e));
      }
    };
    void passo();
    return () => {
      parar = true;
    };
  }, [carregarHistorico]);

  useEffect(() => {
    carregarHistorico();
    api<{ modelos: Modelo[] }>('/api/importacao/modelos')
      .then((r) => setModelos(r.modelos))
      .catch((e) => setErro(mensagemDeErro(e)));
    // se há uma em andamento, mostra
    api<Andamento>('/api/importacao/andamento')
      .then((a) => {
        if (a.andamento) {
          setAndamento(a);
          setVerAndamento(true);
          acompanhar();
        }
      })
      .catch(() => undefined);
  }, [carregarHistorico, acompanhar]);

  /** Trocou o sistema ou o modelo: os arquivos escolhidos eram do outro, começa de novo. */
  function limparArquivos() {
    setArquivos([]);
    setAnalise([]);
    setMes('');
    setResultado(null);
    setErro(null);
    setEnviado(null);
  }

  /** Comissão de seguradora: guarda os arquivos escolhidos (qualquer formato) para enviar. */
  async function escolherComissao(lista: FileList | null) {
    if (!lista?.length) return;
    setErro(null);
    setEnviado(null);
    const novos = await Promise.all([...lista].map(async (f) => ({ nome: f.name, conteudo: await base64(f), tamanho: f.size })));
    const todos = [...arquivos.filter((a) => !novos.some((n) => n.nome === a.nome)), ...novos.map(({ nome, conteudo }) => ({ nome, conteudo }))];
    setArquivos(todos);
    setAnalise(
      todos.map((a) => ({
        nome: a.nome,
        tamanho: novos.find((n) => n.nome === a.nome)?.tamanho ?? analise.find((x) => x.nome === a.nome)?.tamanho ?? 0,
        modelo: null,
        sistema: null,
        linhas: 0,
        meses: [],
        faltam: [],
        erro: null,
      })),
    );
    if (entrada.current) entrada.current.value = '';
  }

  async function enviarComissao() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await api<{
        enviados: number;
        importacao: { linhas: number; repetidas: number; valor: number; periodo: { de: string; ate: string } | null } | null;
      }>('/api/importacao/comissao', { metodo: 'POST', corpo: { modeloId, arquivos } });
      const nomeSeg = modelos.find((m) => m.id === modeloId)?.sistemaNome ?? '';
      setArquivos([]);
      setAnalise([]);
      const i = r.importacao;
      const br = (d: string) => d.split('-').reverse().join('/');
      setEnviado(
        i
          ? `${nomeSeg}: ${i.linhas} pagamentos importados (${i.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})` +
              (i.periodo ? `, de ${br(i.periodo.de)} a ${br(i.periodo.ate)}` : '') +
              (i.repetidas ? `; ${i.repetidas} linhas repetidas entre arquivos ignoradas` : '') +
              '.'
          : `${r.enviados} arquivo(s) da ${nomeSeg} guardado(s). A importação entra quando o modelo desta seguradora for configurado.`,
      );
      carregarHistorico();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  }

  function escolherSistema(s: string) {
    setSistema(s);
    const doSistema = modelos.filter((m) => m.sistema === s);
    setModeloId(doSistema.length === 1 ? doSistema[0]!.id : null); // um modelo só: já vem escolhido
    limparArquivos();
  }

  async function escolher(lista: FileList | null) {
    if (!lista?.length || !modeloId) return;
    setErro(null);
    setResultado(null);
    setAnalisando(true);
    try {
      const novos = await Promise.all([...lista].map(async (f) => ({ nome: f.name, conteudo: await base64(f) })));
      // mesmo nome: substitui; Quiver é um arquivo só (um mês)
      const todos = sistema === 'quiver' ? novos.slice(-1) : [...arquivos.filter((a) => !novos.some((n) => n.nome === a.nome)), ...novos];
      const r = await api<{ arquivos: Analise[]; guardados: Guardados }>('/api/importacao/analisar', { metodo: 'POST', corpo: { arquivos: todos, modeloId } });
      setArquivos(todos);
      setAnalise(r.arquivos);
      setGuardados(r.guardados ?? {});
      // mês: o do Quiver, se veio; senão o do primeiro arquivo reconhecido (Teleport sozinho)
      const base = r.arquivos.find((a) => a.sistema === 'quiver') ?? r.arquivos.find((a) => a.sistema && a.meses.length);
      setMes(base?.meses[0]?.mes ?? '');
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setAnalisando(false);
      if (entrada.current) entrada.current.value = '';
    }
  }

  function remover(nome: string) {
    const i = arquivos.findIndex((a) => a.nome === nome);
    if (i < 0) return;
    setArquivos(arquivos.filter((a) => a.nome !== nome));
    setAnalise(analise.filter((a) => a.nome !== nome));
    setResultado(null);
  }

  // Importa direto (sem simulação: usuário, 16/11/2026).
  async function importar() {
    setErro(null);
    setResultado(null);
    try {
      setFinal(null);
      await api('/api/importacao', { metodo: 'POST', corpo: { mes, modeloId, arquivos } });
      // Mostra a janela já com os arquivos, antes da primeira consulta do andamento.
      setAndamento({ andamento: true, mes, simular: false, segundos: 0, meu: true, arquivos: analise, progresso: null });
      setVerAndamento(true);
      acompanhar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  async function abrir(id: number) {
    if (aberto?.id === id) return setAberto(null);
    setAberto({ id, relatorio: null });
    try {
      const r = await api<{ relatorio: string | null; erro: string | null }>(`/api/importacao/${id}`);
      setAberto({ id, relatorio: r.relatorio ?? r.erro ?? '(sem relatório)' });
    } catch (e) {
      setAberto({ id, relatorio: mensagemDeErro(e) });
    }
  }

  const quivers = analise.filter((a) => a.sistema === 'quiver');
  const teleports = analise.filter((a) => a.sistema === 'teleport');
  const problemas = analise.filter((a) => a.erro || a.faltam.length);
  // Meses que dá para importar: os do Quiver; sem Quiver, os dos arquivos enviados (Teleport sozinho).
  const mesesDisponiveis = [...new Map((quivers.length ? quivers : analise).flatMap((a) => a.meses).map((m) => [m.mes, m])).values()].sort((x, y) =>
    y.mes.localeCompare(x.mes),
  );
  const rodando = andamento?.andamento === true;
  const pronto = !!modeloId && analise.length > 0 && quivers.length <= 1 && !problemas.length && !!mes && !rodando;
  const sistemas = (['quiver', 'teleport'] as const).filter((s) => modelos.some((m) => m.sistema === s));
  // Seguradoras (relatórios de comissão, 24/11/2026), em ordem alfabética, sem repetir.
  const seguradoras = [...new Map(modelos.filter((m) => m.tipo === 'comissao').map((m) => [m.sistema, m.sistemaNome])).entries()].sort((x, y) =>
    x[1].localeCompare(y[1], 'pt-BR'),
  );
  const modelosDoSistema = modelos.filter((m) => m.sistema === sistema);
  const modeloEscolhido = modelos.find((m) => m.id === modeloId) ?? null;
  const ehComissao = modeloEscolhido?.tipo === 'comissao';
  const podeImportar = permissao?.incluir === true;
  const guardadoMes = guardados[mes] ?? {};
  const quando = (g: { criado_em: string; nome: string }) => `${g.nome}, importado em ${dataHora(g.criado_em)}`;
  // Importação de um relatório só: avisa com o que ele vai casar (o último importado do outro sistema no mês).
  const aviso: { texto: string; erro: boolean } | null =
    !analise.length ? null
    : problemas.length ? { texto: 'Corrija os arquivos marcados antes de continuar.', erro: true }
    : quivers.length > 1 ? { texto: 'Envie só um relatório do Quiver por vez (um mês).', erro: true }
    : !mes ? null
    : !quivers.length && teleports.length
      ? guardadoMes.quiver
        ? { texto: `Só o Teleport: vai casar com o Quiver de ${nomeMes(mes)} já importado (${quando(guardadoMes.quiver)}). Apólices já gravadas só são completadas onde estiver vazio.`, erro: false }
        : { texto: `Nenhum Quiver de ${nomeMes(mes)} importado ainda: as vendas entram como só Teleport e se juntam às do Quiver quando ele for importado.`, erro: false }
    : quivers.length && !teleports.length
      ? guardadoMes.teleport
        ? { texto: `Só o Quiver: vai casar com o Teleport de ${nomeMes(mes)} já importado (${quando(guardadoMes.teleport)}).`, erro: false }
        : { texto: `Nenhum Teleport de ${nomeMes(mes)} importado ainda: as vendas de loja ficam sem vendedor até o Teleport ser importado (ele completa depois).`, erro: false }
    : null;

  return (
    <div className="cad importacao">
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <section className="importacao__envio" aria-label="Arquivos do mês">
        {/* 1º o sistema, 2º o modelo, 3º o arquivo (usuário, 16/11/2026) */}
        <div className="cad-barra">
          <label className="ver-por">
            Sistema
            <select value={sistema} onChange={(e) => escolherSistema(e.target.value)} disabled={rodando || analisando || enviando}>
              <option value="">Escolha…</option>
              {/* Sistema = Quiver, Teleport ou a seguradora (só o nome); o tipo fica no Modelo (24/11/2026). */}
              {sistemas.map((s) => (
                <option key={s} value={s}>
                  {NOME_SISTEMA[s]}
                </option>
              ))}
              {seguradoras.map(([codigo, nome]) => (
                <option key={codigo} value={codigo}>
                  {nome}
                </option>
              ))}
            </select>
          </label>
          <label className="ver-por">
            Modelo
            <select
              value={modeloId ?? ''}
              onChange={(e) => {
                setModeloId(e.target.value ? Number(e.target.value) : null);
                limparArquivos();
              }}
              disabled={!sistema || rodando || analisando}
            >
              <option value="">{sistema ? 'Escolha…' : 'Escolha o sistema'}</option>
              {modelosDoSistema.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </select>
          </label>
          <input
            ref={entrada}
            type="file"
            // .do/.htm: extrato analítico do portal da Porto (HTML com extensão .do, 24/11/2026)
            accept={ehComissao ? '.csv,.xlsx,.xls,.pdf,.txt,.do,.htm,.html' : '.csv'}
            multiple={ehComissao || sistema === 'teleport'}
            hidden
            onChange={(e) => void (ehComissao ? escolherComissao(e.target.files) : escolher(e.target.files))}
          />
          <button
            type="button"
            className="botao botao--discreto"
            onClick={() => entrada.current?.click()}
            disabled={!modeloId || analisando || rodando || enviando || !podeImportar}
            title={!modeloId ? 'Escolha o sistema e o modelo primeiro' : undefined}
          >
            {analisando
              ? 'Lendo arquivo…'
              : ehComissao
                ? arquivos.length
                  ? '+ Arquivo'
                  : 'Escolher arquivos'
                : arquivos.length
                  ? sistema === 'teleport'
                    ? '+ Arquivo'
                    : 'Trocar arquivo'
                  : 'Escolher arquivo (CSV)'}
          </button>
          {ehComissao && arquivos.length > 0 && (
            <button type="button" className="botao botao--primario" onClick={() => void enviarComissao()} disabled={enviando || !podeImportar}>
              {enviando ? 'Enviando…' : 'Enviar'}
            </button>
          )}
        </div>
        {ehComissao && !modeloEscolhido?.configurado && (
          <p className="alerta alerta--aviso">
            O modelo de comissão da {modeloEscolhido?.sistemaNome} ainda não está configurado: o arquivo fica guardado e a importação entra quando ele for configurado
            (CSV, Excel ou PDF; pode mandar vários).
          </p>
        )}
        {enviado && (
          <p className="alerta alerta--sucesso" role="status">
            {enviado}
          </p>
        )}
        {modeloEscolhido?.instrucoes && <p className="texto-discreto importacao__instrucoes">{modeloEscolhido.instrucoes}</p>}

        {analise.length > 0 && (
          <ul className="importacao__arquivos">
            {analise.map((a) => (
              <li key={a.nome} className={`importacao__arquivo${a.erro || a.faltam.length ? ' importacao__arquivo--erro' : ''}`}>
                <div>
                  <strong>{ehComissao ? `${modeloEscolhido?.sistemaNome} · ${modeloEscolhido?.nome}` : (a.modelo ?? 'Modelo não reconhecido')}</strong>
                  <span className="texto-discreto">
                    {' '}
                    · {a.nome} · {tamanho(a.tamanho)}
                  </span>
                  <div className="texto-discreto">
                    {ehComissao ? 'Pronto para enviar' : a.erro ??
                      (a.faltam.length
                        ? `Faltam as colunas: ${a.faltam.join(', ')}`
                        : `${formatarInteiro(a.linhas)} linhas · ${a.meses
                            .slice(0, 3)
                            .map((m) => `${nomeMes(m.mes)} (${formatarInteiro(m.linhas)})`)
                            .join(', ')}`)}
                  </div>
                </div>
                <button type="button" className="botao botao--discreto" onClick={() => remover(a.nome)} disabled={rodando} aria-label={`Tirar ${a.nome}`}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        {aviso && <p className={`alerta ${aviso.erro ? 'alerta--erro' : 'alerta--aviso'}`}>{aviso.texto}</p>}

        {mesesDisponiveis.length > 0 && !problemas.length && quivers.length <= 1 && (
          <div className="cad-barra">
            <label className="ver-por">
              Mês
              <select value={mes} onChange={(e) => setMes(e.target.value)} disabled={rodando}>
                {mesesDisponiveis.map((m) => (
                  <option key={m.mes} value={m.mes}>
                    {nomeMes(m.mes)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="botao botao--primario" onClick={() => void importar()} disabled={!pronto || !podeImportar}>
              Importar
            </button>
            <span className="texto-discreto">Apólice já importada só é completada onde estiver vazio.</span>
          </div>
        )}

        {rodando && (
          <p className="alerta alerta--aviso" role="status">
            {andamento?.simular ? 'Simulando' : 'Importando'} {andamento?.mes ? nomeMes(andamento.mes) : ''}… {andamento?.segundos ?? 0} s
            {andamento?.meu === false ? ' (iniciada por outra pessoa)' : ''}{' '}
            {!verAndamento && (
              <button type="button" className="botao botao--discreto" onClick={() => setVerAndamento(true)}>
                Ver andamento
              </button>
            )}
          </p>
        )}
      </section>

      {resultado && (
        <section className="importacao__resultado" aria-label="Resultado">
          <h3>
            {resultado.simulacao ? 'Simulação' : 'Importação'} de {nomeMes(resultado.mes)}
            {resultado.simulacao ? ' · nada foi gravado' : ' · gravado'}
          </h3>
          <NumerosResultado resultado={resultado} />
          <details>
            <summary>Relatório completo</summary>
            <pre className="importacao__relatorio">{resultado.relatorio.join('\n')}</pre>
          </details>
        </section>
      )}

      {enviosComissao && enviosComissao.length > 0 && (
        <section aria-label="Relatórios de comissão enviados">
          <h3 className="importacao__titulo">Relatórios de comissão enviados</h3>
          <div className="tabela-rolante cad-tabela">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Seguradora</th>
                  <th>Arquivo</th>
                  <th>Situação</th>
                  <th>Quem</th>
                </tr>
              </thead>
              <tbody>
                {enviosComissao.map((e) => (
                  <tr key={e.id} title={e.observacao ?? undefined}>
                    <td>{dataHora(e.enviado_em)}</td>
                    <td>{e.seguradora}</td>
                    <td>
                      {e.nome} <span className="texto-discreto">· {tamanho(e.tamanho)}</span>
                    </td>
                    <td>
                      <span className={`etiqueta ${e.situacao === 'importado' ? 'etiqueta--ok' : 'etiqueta--tranquilo'}`}>{SITUACAO_ENVIO[e.situacao]}</span>
                    </td>
                    <td>{e.usuario}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section aria-label="Histórico">
        <h3 className="importacao__titulo">Histórico</h3>
        <div className="tabela-rolante cad-tabela">
          <table className="tabela">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Mês</th>
                <th>Situação</th>
                <th>Modelo</th>
                <th className="tabela__num">Apólices</th>
                <th className="tabela__num">Gravadas</th>
                <th>Quem</th>
              </tr>
            </thead>
            <tbody>
              {historico?.length === 0 && (
                <tr>
                  <td colSpan={7} className="cad-vazio">
                    Nenhuma importação pela tela ainda.
                  </td>
                </tr>
              )}
              {historico?.map((h) => (
                <tr key={h.id} className="cad-linha--clicavel" tabIndex={0} onClick={() => void abrir(h.id)} onKeyDown={(e) => e.key === 'Enter' && void abrir(h.id)} title="Ver o relatório">
                  <td>{dataHora(h.criado_em)}</td>
                  <td>{nomeMes(h.mes)}</td>
                  <td>
                    {h.situacao === 'erro' ? <span className="etiqueta etiqueta--critico">Erro</span> : <span className="etiqueta etiqueta--ok">Concluída</span>}
                  </td>
                  <td>
                    <Modelos arquivos={h.arquivos} />
                  </td>
                  <td className="tabela__num">{h.numeros ? formatarInteiro(h.numeros.apolices) : '—'}</td>
                  <td className="tabela__num">{h.gravado ? formatarInteiro(h.gravado.apolices ?? 0) : '—'}</td>
                  <td>{h.usuario}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {aberto && <pre className="importacao__relatorio">{aberto.relatorio ?? 'Carregando…'}</pre>}
      </section>

      <Modal
        aberto={verAndamento && rodando}
        aoFechar={() => setVerAndamento(false)}
        titulo={`${andamento?.simular ? 'Simulando' : 'Importando'} ${andamento?.mes ? nomeMes(andamento.mes) : ''}`}
        descricao={andamento?.meu === false ? 'Iniciada por outra pessoa.' : undefined}
        tamanho="pequeno"
      >
        <div className="modal__conteudo importacao__janela">
          <ListaArquivos arquivos={andamento?.arquivos ?? []} />
          <div className="importacao__etapa" role="status" aria-live="polite">
            <div className="importacao__etapa-texto">
              <strong>{andamento?.progresso?.etapa ?? 'Começando…'}</strong>
              {andamento?.progresso?.total ? (
                <span className="texto-discreto">
                  {formatarInteiro(andamento.progresso.feito ?? 0)} de {formatarInteiro(andamento.progresso.total)}
                </span>
              ) : null}
            </div>
            <div
              className={`importacao__barra${andamento?.progresso?.total ? '' : ' importacao__barra--indeterminada'}`}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={andamento?.progresso?.total ?? undefined}
              aria-valuenow={andamento?.progresso?.total ? (andamento.progresso.feito ?? 0) : undefined}
            >
              <span
                style={
                  andamento?.progresso?.total
                    ? { width: `${Math.round(((andamento.progresso.feito ?? 0) / andamento.progresso.total) * 100)}%` }
                    : undefined
                }
              />
            </div>
            <span className="texto-discreto">
              {duracao(andamento?.segundos ?? 0)} · {andamento?.simular ? 'simulação: nada é gravado' : 'pode fechar esta janela, a importação continua'}
            </span>
          </div>
        </div>
      </Modal>

      <Modal
        aberto={!!final}
        aoFechar={() => setFinal(null)}
        titulo={
          final?.erro
            ? `${final.simular ? 'Simulação' : 'Importação'} com erro`
            : `${final?.simular ? 'Simulação concluída' : 'Importação concluída'}`
        }
        descricao={final ? `${nomeMes(final.mes)} · ${duracao(final.segundos)}${final.simular && !final.erro ? ' · nada foi gravado' : ''}` : undefined}
        tamanho={final?.resultado ? 'largo' : 'pequeno'}
      >
        {final && (
          <div className="modal__conteudo importacao__janela">
            {final.erro ? (
              <p className="alerta alerta--erro" role="alert">
                {final.erro}
              </p>
            ) : (
              <p className="alerta alerta--sucesso" role="status">
                {final.simular
                  ? 'Simulação feita sem problemas. Confira os números e clique em Importar para gravar.'
                  : `Importação gravada com sucesso: ${formatarInteiro(final.resultado?.gravado?.apolices ?? 0)} apólices novas.`}
              </p>
            )}
            <ListaArquivos arquivos={final.arquivos} />
            {final.resultado && <NumerosResultado resultado={final.resultado} />}
            {final.resultado && (
              <details>
                <summary>Relatório completo</summary>
                <pre className="importacao__relatorio">{final.resultado.relatorio.join('\n')}</pre>
              </details>
            )}
            <div className="cad-acoes-form">
              <button type="button" className="botao botao--primario" onClick={() => setFinal(null)}>
                Fechar
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
