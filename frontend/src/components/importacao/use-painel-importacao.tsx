'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarMoedaCentavos } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';
import { type Analise, type Andamento, duracao, FECHA_EM, type Fase, type Final, type Modelo, nomeMes } from './comum';
import { useHistoricoImportacao } from './use-historico-importacao';

/** Conteúdo do arquivo em base64 (sem o prefixo data:). */
function base64(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => falha(new Error(`Não foi possível ler ${arquivo.name}.`));
    r.readAsDataURL(arquivo);
  });
}

/**
 * Estado, efeitos e ações da tela de importação (o PainelImportacao só desenha): sistema e modelo,
 * arquivos lidos, a janela única (lendo → prévia → andamento → fim) e o acompanhamento em segundo plano.
 * O histórico fica em `h` (useHistoricoImportacao).
 */
export function usePainelImportacao() {
  const permissao = usePermissaoTela('importacao');
  const entrada = useRef<HTMLInputElement>(null);
  const [arquivos, setArquivos] = useState<{ nome: string; conteudo: string }[]>([]);
  const [analise, setAnalise] = useState<Analise[]>([]);
  const [mes, setMes] = useState('');
  const [analisando, setAnalisando] = useState(false);
  const [andamento, setAndamento] = useState<Andamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  /** Modelos ativos; o usuário escolhe o sistema e o modelo ANTES do arquivo (16/11/2026). */
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [sistema, setSistema] = useState<string>('');
  /** Envio de relatório de comissão em curso. */
  const [enviando, setEnviando] = useState(false);
  const [modeloId, setModeloId] = useState<number | null>(null);
  /**
   * Janela única da importação (usuário, 01/12/2026): lê o arquivo → prévia com Cancelar / Importar →
   * andamento → fim (Fechar, ou fecha sozinha depois de FECHA_EM segundos quando deu certo).
   * No andamento pode fechar: a importação continua e a tela mostra "Ver andamento".
   */
  const [janela, setJanela] = useState<Fase | null>(null);
  /** Fim da importação de produção que esta tela acompanhou (sucesso ou erro). */
  const [final, setFinal] = useState<Final | null>(null);
  /** Fim do envio de relatório de comissão. */
  const [fimComissao, setFimComissao] = useState<{ erro: string | null; texto: string } | null>(null);
  /** Segundos até a janela de fim fechar sozinha (null: não fecha). */
  const [contagem, setContagem] = useState<number | null>(null);
  const h = useHistoricoImportacao(setErro);
  const { carregarHistorico } = h;

  // Fim com sucesso: conta FECHA_EM segundos e fecha sozinha (com erro fica aberta para ler).
  const sucessoJanela = janela === 'fim' && (fimComissao ? !fimComissao.erro : !!final && !final.erro);
  const [sucessoAnterior, setSucessoAnterior] = useState(false);
  if (sucessoJanela !== sucessoAnterior) {
    setSucessoAnterior(sucessoJanela);
    setContagem(sucessoJanela ? FECHA_EM : null);
  }
  useEffect(() => {
    if (contagem === null) return;
    if (contagem <= 0) {
      fecharJanela();
      return;
    }
    const t = setTimeout(() => setContagem((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contagem]);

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
        if (a.ultimo) {
          setFinal(a.ultimo);
          setFimComissao(null);
          setJanela('fim');
        } else setJanela((j) => (j === 'andamento' ? null : j));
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
          setJanela('andamento');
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
    setErro(null);
  }

  /** Fecha a janela. Na prévia é o Cancelar (descarta os arquivos lidos); no fim limpa para a próxima. */
  function fecharJanela() {
    if (janela === 'lendo') return;
    if (janela === 'previa' || janela === 'fim') {
      limparArquivos();
      setFinal(null);
      setFimComissao(null);
    }
    setContagem(null);
    setJanela(null);
  }

  /** Comissão de seguradora: guarda os arquivos escolhidos (qualquer formato) para enviar. */
  async function escolherComissao(lista: FileList | null) {
    if (!lista?.length) return;
    setErro(null);
    const novos = await Promise.all([...lista].map(async (f) => ({ nome: f.name, conteudo: await base64(f), tamanho: f.size })));
    // "+ Arquivo" na prévia soma aos já escolhidos; fora dela começa do zero
    const base = janela === 'previa' ? arquivos : [];
    const todos = [...base.filter((a) => !novos.some((n) => n.nome === a.nome)), ...novos.map(({ nome, conteudo }) => ({ nome, conteudo }))];
    setArquivos(todos);
    setAnalise(
      todos.map((a) => ({
        nome: a.nome,
        tamanho: novos.find((n) => n.nome === a.nome)?.tamanho ?? (janela === 'previa' ? analise : []).find((x) => x.nome === a.nome)?.tamanho ?? 0,
        modelo: null,
        sistema: null,
        linhas: 0,
        meses: [],
        faltam: [],
        erro: null,
      })),
    );
    if (entrada.current) entrada.current.value = '';
    setJanela('previa');
  }

  async function enviarComissao() {
    setEnviando(true);
    setErro(null);
    setJanela('andamento');
    try {
      const r = await api<{
        enviados: number;
        importacao: { linhas: number; repetidas: number; valor: number; periodo: { de: string; ate: string } | null } | null;
      }>('/api/importacao/comissao', { metodo: 'POST', corpo: { modeloId, arquivos } });
      const nomeSeg = modelos.find((m) => m.id === modeloId)?.sistemaNome ?? '';
      setArquivos([]);
      setAnalise([]);
      const i = r.importacao;
      setFimComissao({
        erro: null,
        texto: i
          ? `${nomeSeg}: ${i.linhas} pagamentos importados (${formatarMoedaCentavos(i.valor)})` +
            (i.periodo ? `, de ${formatarData(i.periodo.de)} a ${formatarData(i.periodo.ate)}` : '') +
            (i.repetidas ? `; ${i.repetidas} linhas repetidas entre arquivos ignoradas` : '') +
            '.'
          : `${r.enviados} arquivo(s) da ${nomeSeg} guardado(s). A importação entra quando o modelo desta seguradora for configurado.`,
      });
      setJanela('fim');
      carregarHistorico();
    } catch (e) {
      setFimComissao({ erro: mensagemDeErro(e), texto: '' });
      setJanela('fim');
      carregarHistorico();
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

  function escolherModelo(id: number | null) {
    setModeloId(id);
    limparArquivos();
  }

  async function escolher(lista: FileList | null) {
    if (!lista?.length || !modeloId) return;
    setErro(null);
    setAnalisando(true);
    const jaEscolhidos = janela === 'previa' ? arquivos : [];
    setJanela('lendo');
    try {
      const novos = await Promise.all([...lista].map(async (f) => ({ nome: f.name, conteudo: await base64(f) })));
      // mesmo nome: substitui; Quiver é um arquivo só (um mês)
      const todos = sistema === 'quiver' ? novos.slice(-1) : [...jaEscolhidos.filter((a) => !novos.some((n) => n.nome === a.nome)), ...novos];
      const r = await api<{ arquivos: Analise[] }>('/api/importacao/analisar', { metodo: 'POST', corpo: { arquivos: todos, modeloId } });
      setArquivos(todos);
      setAnalise(r.arquivos);
      // mês: o do Quiver, se veio; senão o do primeiro arquivo reconhecido (Teleport sozinho)
      const base = r.arquivos.find((a) => a.sistema === 'quiver') ?? r.arquivos.find((a) => a.sistema && a.meses.length);
      // arquivo com vários meses: já vem marcado "Todos os meses do arquivo"
      setMes((base?.meses.length ?? 0) > 1 ? 'todos' : (base?.meses[0]?.mes ?? ''));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setAnalisando(false);
      setJanela('previa');
      if (entrada.current) entrada.current.value = '';
    }
  }

  function remover(nome: string) {
    const i = arquivos.findIndex((a) => a.nome === nome);
    if (i < 0) return;
    setArquivos(arquivos.filter((a) => a.nome !== nome));
    setAnalise(analise.filter((a) => a.nome !== nome));
  }

  // Importa direto (sem simulação: usuário, 16/11/2026).
  async function importar() {
    setErro(null);
    try {
      setFinal(null);
      const r = await api<{ mes: string }>('/api/importacao', { metodo: 'POST', corpo: { mes, modeloId, arquivos } });
      // Mostra a janela já com os arquivos, antes da primeira consulta do andamento.
      setAndamento({ andamento: true, mes: r.mes, simular: false, segundos: 0, meu: true, arquivos: analise, progresso: null });
      setJanela('andamento');
      acompanhar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  const quivers = analise.filter((a) => a.sistema === 'quiver');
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
  // Quiver ou Teleport sozinho: sem aviso de com o que vai casar (usuário, 01/12/2026: "não quero
  // que exiba essas informações"); só os erros que impedem importar.
  const aviso: { texto: string; erro: boolean } | null = !analise.length
    ? null
    : problemas.length
      ? { texto: 'Corrija os arquivos marcados antes de continuar.', erro: true }
      : quivers.length > 1
        ? { texto: 'Envie só um relatório do Quiver por vez (um mês).', erro: true }
        : null;

  const erroFim = janela === 'fim' ? (fimComissao?.erro ?? final?.erro ?? null) : null;
  const tituloJanela =
    janela === 'lendo'
      ? 'Lendo arquivo…'
      : janela === 'previa'
        ? ehComissao
          ? `Comissão · ${modeloEscolhido?.sistemaNome ?? ''}`
          : 'Conferir antes de importar'
        : janela === 'andamento'
          ? ehComissao && enviando
            ? `Importando comissão · ${modeloEscolhido?.sistemaNome ?? ''}`
            : `Importando ${andamento?.mes ? nomeMes(andamento.mes) : ''}`
          : erroFim
            ? 'Importação com erro'
            : 'Importação concluída';
  const descJanela =
    janela === 'previa'
      ? modeloEscolhido
        ? `${modeloEscolhido.sistemaNome} · ${modeloEscolhido.nome}`
        : undefined
      : janela === 'andamento' && andamento?.meu === false && !enviando
        ? 'Iniciada por outra pessoa.'
        : janela === 'fim' && final && !fimComissao
          ? `${nomeMes(final.mes)} · ${duracao(final.segundos)}`
          : undefined;

  return {
    h,
    entrada,
    erro,
    arquivos,
    analise,
    mes,
    setMes,
    analisando,
    andamento,
    rodando,
    enviando,
    sistema,
    sistemas,
    seguradoras,
    escolherSistema,
    modeloId,
    escolherModelo,
    modelosDoSistema,
    modeloEscolhido,
    ehComissao,
    podeImportar,
    escolher,
    escolherComissao,
    remover,
    importar,
    enviarComissao,
    mesesDisponiveis,
    problemas,
    quivers,
    pronto,
    aviso,
    janela,
    setJanela,
    fecharJanela,
    tituloJanela,
    descJanela,
    final,
    fimComissao,
    erroFim,
    contagem,
    setContagem,
  };
}

export type ContextoPainelImportacao = ReturnType<typeof usePainelImportacao>;
