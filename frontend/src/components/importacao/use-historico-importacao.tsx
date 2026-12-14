'use client';

import { useCallback, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';
import { type ArquivoParaBaixar, type EnvioComissao, type ItemHistorico, type LinhaHistorico, POR_PAGINA } from './comum';
import { type Direcao } from './FiltroColuna';
import { type CamposLinha, type ColunaHist, type FiltrosHistorico, FILTROS_VAZIOS, camposDaLinha, valorOrdem } from './historico-dados';

/**
 * Estado do histórico da importação: as duas listas (produção e comissão), o funil de cada coluna
 * (filtro e ordem), a página e o relatório aberto. `aoErro` mostra a falha no aviso da tela.
 */
export function useHistoricoImportacao(aoErro: (mensagem: string) => void) {
  const [historico, setHistorico] = useState<ItemHistorico[] | null>(null);
  /** Relatórios de comissão enviados (seguradoras). */
  const [enviosComissao, setEnviosComissao] = useState<EnvioComissao[] | null>(null);
  const [aberto, setAberto] = useState<{ id: number; relatorio: string | null; arquivos: ArquivoParaBaixar[] } | null>(null);
  /** Página do histórico (usuário, 01/12/2026: uma lista só, paginada). */
  const [pag, setPag] = useState(1);
  /** Filtro e ordem pelo funil de cada cabeçalho (usuário, 01/12/2026: "de A a Z, de Z a A e personalizado"). */
  const [filtros, setFiltros] = useState<FiltrosHistorico>(FILTROS_VAZIOS);
  const [ordem, setOrdem] = useState<{ col: ColunaHist; dir: Direcao }>({ col: 'quando', dir: 'desc' });
  const [menuCol, setMenuCol] = useState<ColunaHist | null>(null);
  const filtrar = <K extends keyof FiltrosHistorico>(campo: K, valor: FiltrosHistorico[K]) => {
    setFiltros((f) => ({ ...f, [campo]: valor }));
    setPag(1);
  };
  /** Props comuns do funil de uma coluna. */
  const funil = (col: ColunaHist, filtrada: boolean, limpar?: () => void) => ({
    aberto: menuCol === col,
    aoAbrir: (abrir: boolean) => setMenuCol(abrir ? col : null),
    ordem: ordem.col === col ? ordem.dir : null,
    aoOrdenar: (dir: Direcao) => {
      setOrdem({ col, dir });
      setPag(1);
      setMenuCol(null);
    },
    filtrada,
    aoLimpar: limpar
      ? () => {
          limpar();
          setPag(1);
        }
      : undefined,
  });
  /** "× Limpar filtros e ordem". */
  function limparFiltros() {
    setFiltros(FILTROS_VAZIOS);
    setOrdem({ col: 'quando', dir: 'desc' });
    setPag(1);
  }

  const carregarHistorico = useCallback(() => {
    api<{ importacoes: ItemHistorico[] }>('/api/importacao')
      .then((r) => setHistorico(r.importacoes))
      .catch((e) => aoErro(mensagemDeErro(e)));
    api<{ enviados: EnvioComissao[] }>('/api/importacao/comissao')
      .then((r) => setEnviosComissao(r.enviados))
      .catch((e) => aoErro(mensagemDeErro(e)));
  }, [aoErro]);

  async function abrir(id: number) {
    setAberto({ id, relatorio: null, arquivos: [] });
    try {
      const r = await api<{ relatorio: string | null; erro: string | null; arquivos_enviados: ArquivoParaBaixar[] }>(`/api/importacao/${id}`);
      setAberto({ id, relatorio: r.relatorio ?? r.erro ?? '(sem relatório)', arquivos: r.arquivos_enviados ?? [] });
    } catch (e) {
      setAberto({ id, relatorio: mensagemDeErro(e), arquivos: [] });
    }
  }

  // Histórico único (usuário, 01/12/2026: "manter tudo em um só"): importações de produção e
  // relatórios de comissão enviados, juntos e do mais recente para o mais antigo.
  const linhas: LinhaHistorico[] = [
    ...(historico ?? []).map((h) => ({ tipo: 'importacao' as const, quando: h.criado_em, h })),
    ...(enviosComissao ?? []).map((e) => ({ tipo: 'comissao' as const, quando: e.enviado_em, e })),
  ].sort((x, y) => y.quando.localeCompare(x.quando));
  // Filtros do cabeçalho: as opções saem do próprio histórico.
  const camposLinhas = linhas.map((l) => ({ l, c: camposDaLinha(l) }));
  const opcoes = (pegar: (c: CamposLinha) => string[]) =>
    [...new Set(camposLinhas.flatMap(({ c }) => pegar(c)))].filter(Boolean).sort((x, y) => x.localeCompare(y, 'pt-BR'));
  const opcoesOrigem = opcoes((c) => c.origens);
  const opcoesSituacao = opcoes((c) => [c.situacao]);
  const opcoesQuem = opcoes((c) => [c.quem]);
  const buscaArquivo = filtros.arquivo.trim().toLowerCase();
  const filtrando = Object.values(filtros).some((v) => (Array.isArray(v) ? true : !!v)) || ordem.col !== 'quando' || ordem.dir !== 'desc';
  const naLista = (lista: string[] | null, valores: string[]) => lista === null || valores.some((v) => lista.includes(v));
  const linhasFiltradas = camposLinhas
    .filter(
      ({ c }) =>
        (!filtros.de || c.dia >= filtros.de) &&
        (!filtros.ate || c.dia <= filtros.ate) &&
        naLista(filtros.origem, c.origens) &&
        naLista(filtros.oque, [c.oque]) &&
        (!buscaArquivo || c.arquivo.toLowerCase().includes(buscaArquivo)) &&
        naLista(filtros.situacao, [c.situacao]) &&
        naLista(filtros.quem, [c.quem]),
    )
    .sort((x, y) => {
      const a = valorOrdem(x.c, ordem.col);
      const b = valorOrdem(y.c, ordem.col);
      const r = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'pt-BR', { numeric: true });
      // empate: o mais recente primeiro
      return (ordem.dir === 'asc' ? r : -r) || y.c.quando.localeCompare(x.c.quando);
    })
    .map(({ l }) => l);
  const paginas = Math.max(1, Math.ceil(linhasFiltradas.length / POR_PAGINA));
  const pagAtual = Math.min(pag, paginas);
  const linhasPagina = linhasFiltradas.slice((pagAtual - 1) * POR_PAGINA, pagAtual * POR_PAGINA);
  const itemAberto = aberto ? (historico ?? []).find((h) => h.id === aberto.id) : undefined;

  return {
    historico,
    enviosComissao,
    carregarHistorico,
    aberto,
    setAberto,
    abrir,
    itemAberto,
    filtros,
    setFiltros,
    filtrar,
    funil,
    limparFiltros,
    filtrando,
    opcoesOrigem,
    opcoesSituacao,
    opcoesQuem,
    linhas,
    linhasFiltradas,
    linhasPagina,
    paginas,
    pagAtual,
    setPag,
  };
}

export type ContextoHistoricoImportacao = ReturnType<typeof useHistoricoImportacao>;
