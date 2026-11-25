'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { CotacaoDetalhe } from '@/components/cotacoes/CotacaoDetalhe';
import { ModalCliente } from '@/components/clientes/ModalCliente';
import { Modal } from '@/components/Modal';
import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarInteiro } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Clientes › Cotações (tela "cotacao"; usuário, 09/11/2026): a tela da
 * COTAÇÃO, diferente do cadastro de cliente (Novo cliente).
 *
 * QUADRO (Kanban, padrão; cabe na tela, cada coluna rola por dentro):
 *   A renovar › Em cotação › Aguardando retorno › Fechadas › Perdidas.
 *  - A renovar: apólices vigentes que vencem nos próximos 60 dias, sem
 *    cotação de renovação — para quem cuida das renovações. Arrastar para
 *    "Em cotação" (ou "Iniciar renovação") abre a cotação de renovação.
 *  - As outras colunas são a situação da cotação ("Em cotação" = valor
 *    gravado "Em andamento"); arrastar o cartão muda a situação.
 *  - Fechadas e Perdidas: últimos 30 dias.
 * LISTA: a tabela com filtro de situação e paginação.
 */

interface Item {
  id: number;
  data: string;
  status: string;
  cliente: { id: number; nome: string; documento: string };
  ramo: string;
  tipo: string;
  responsavel: string;
  seguradoras: number;
  cotadas: number;
  melhor: { seguradora: string; premio: number } | null;
  /** Cotação de renovação (ligada a uma apólice): pode voltar para "A renovar". */
  renovacao: boolean;
}

interface Resposta {
  itens: Item[];
  total: number;
  pagina: number;
  tamanhoPagina: number;
  porStatus: Record<string, number>;
}

interface Renovar {
  apoliceId: number;
  numero: string | null;
  cliente: { id: number; nome: string; documento: string };
  ramo: string;
  seguradora: string;
  fimVigencia: string;
  premio: number | null;
  responsavel: string | null;
  grupo: string | null;
}

type Coluna = 'renovar' | 'Em andamento' | 'Aguardando retorno' | 'Fechada' | 'Perdida';

const COLUNAS: { chave: Coluna; titulo: string; dica: string }[] = [
  { chave: 'renovar', titulo: 'A renovar', dica: 'Apólices que vencem nos próximos 60 dias' },
  { chave: 'Em andamento', titulo: 'Em cotação', dica: 'Levantando os valores das seguradoras' },
  { chave: 'Aguardando retorno', titulo: 'Aguardando retorno', dica: 'Proposta enviada, esperando o cliente' },
  { chave: 'Fechada', titulo: 'Fechadas', dica: 'Últimos 30 dias' },
  { chave: 'Perdida', titulo: 'Perdidas', dica: 'Últimos 30 dias' },
];

/** Nome da situação na tela ("Em andamento" é gravado, "Em cotação" é o que se lê). */
const ROTULO_STATUS: Record<string, string> = { 'Em andamento': 'Em cotação', 'Aguardando retorno': 'Aguardando retorno', Fechada: 'Fechada', Perdida: 'Perdida' };
const CLASSE_STATUS: Record<string, string> = { 'Em andamento': 'etiqueta--atencao', 'Aguardando retorno': 'etiqueta--atencao', Fechada: 'etiqueta--ok', Perdida: 'etiqueta--tranquilo' };
/** Botões do cartão, por situação. */
const ACOES: Record<string, { para: string; rotulo: string }[]> = {
  'Em andamento': [
    { para: 'Aguardando retorno', rotulo: 'Enviada' },
    { para: 'Fechada', rotulo: 'Fechar' },
    { para: 'Perdida', rotulo: 'Perdida' },
  ],
  'Aguardando retorno': [
    { para: 'Fechada', rotulo: 'Fechar' },
    { para: 'Perdida', rotulo: 'Perdida' },
  ],
  Fechada: [{ para: 'Em andamento', rotulo: 'Reabrir' }],
  Perdida: [{ para: 'Em andamento', rotulo: 'Reabrir' }],
};

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
const diasAte = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00`)) / 86400000);

type Arrastado = { tipo: 'cotacao'; id: number } | { tipo: 'renovar'; id: number };

export default function Pagina(): React.JSX.Element {
  // useSearchParams precisa de Suspense (a página é pré-renderizada).
  return (
    <Suspense fallback={null}>
      <Cotacoes />
    </Suspense>
  );
}

function Cotacoes(): React.JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const permissao = usePermissaoTela('cotacao');
  const podeMudar = !!(permissao?.incluir || permissao?.editar);
  const [modo, setModo] = useState<'quadro' | 'lista'>('quadro');
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [status, setStatus] = useState('Em andamento');
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<(Resposta & { chave: string; renovar: Renovar[] }) | null>(null);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<{ id: number; titulo: string; descricao: string } | null>(null);
  const [nova, setNova] = useState(false);
  const [arrastando, setArrastando] = useState<Arrastado | null>(null);
  const [alvo, setAlvo] = useState<Coluna | null>(null);
  /** Situação mudada aqui e ainda não recarregada (para o cartão andar na hora). */
  const [mudancas, setMudancas] = useState<Record<number, string>>({});
  const [renovando, setRenovando] = useState<number | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  function aoDigitar(valor: string) {
    setBusca(valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      setTermo(valor.trim());
      setPagina(1);
    }, 300);
  }

  const qs = new URLSearchParams();
  if (modo === 'quadro') qs.set('quadro', '1');
  else {
    qs.set('pagina', String(pagina));
    // "A renovar" não é situação de cotação: a lista mostra as apólices (o status não vai para a API).
    if (status && status !== 'renovar') qs.set('status', status);
    else if (status === 'renovar') qs.set('renovar', '1');
  }
  if (termo) qs.set('busca', termo);
  const chave = `${qs}#${versao}`;
  const carregando = dados?.chave !== chave;

  useEffect(() => {
    let cancelado = false;
    const consulta = new URLSearchParams(chave.split('#')[0]);
    const buscaAtual = consulta.get('busca');
    Promise.all([
      api<Resposta>(`/api/cotacoes?${consulta}`),
      // Apólices a renovar (mesma busca): coluna do quadro, opção "A renovar" da lista e a contagem do filtro.
      api<{ itens: Renovar[] }>(`/api/cotacoes/renovar${buscaAtual ? `?${new URLSearchParams({ busca: buscaAtual })}` : ''}`),
    ])
      .then(([r, ren]) => {
        if (cancelado) return;
        setDados({ ...r, renovar: ren.itens, chave });
        setMudancas({});
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [chave]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  // /cotacoes?cotacao=<id> (usuário, 11/11/2026): o Finalizar da cotação nova vem para cá — o quadro
  // recarrega (o cartão está em "Em cotação") e a cotação abre com o cliente.
  const abrirId = Number(params.get('cotacao')) || null;
  useEffect(() => {
    if (!abrirId) return;
    setModo('quadro');
    recarregar();
    setAberta({ id: abrirId, titulo: `Cotação nº ${abrirId}`, descricao: 'Em cotação' });
    api<{ cliente: { nome: string }; ramo: { nome: string } }>(`/api/cotacoes/${abrirId}`)
      .then((c) => setAberta((a) => (a?.id === abrirId ? { ...a, descricao: `${c.cliente.nome} · ${c.ramo.nome} · Em cotação` } : a)))
      .catch(() => undefined);
    router.replace('/cotacoes');
  }, [abrirId, recarregar, router]);

  async function mudarStatus(c: Item, novo: string) {
    if (c.status === novo) return;
    setMudancas((m) => ({ ...m, [c.id]: novo }));
    try {
      await api(`/api/cotacoes/${c.id}/status`, { metodo: 'PUT', corpo: { status: novo } });
      setErro(null);
      recarregar();
    } catch (e) {
      setMudancas((m) => Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== c.id)));
      setErro(mensagemDeErro(e));
    }
  }

  /** Abre a cotação de renovação da apólice e já mostra os valores. */
  async function renovar(r: Renovar) {
    setRenovando(r.apoliceId);
    try {
      const { id } = await api<{ id: number }>(`/api/cotacoes/renovar/${r.apoliceId}`, { metodo: 'POST' });
      setErro(null);
      recarregar();
      setAberta({ id, titulo: `Renovação · cotação nº ${id}`, descricao: `${r.cliente.nome} · ${r.ramo} · vence em ${formatarData(r.fimVigencia)}` });
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setRenovando(null);
    }
  }

  /** Desfaz o início da renovação: apaga a cotação e a apólice volta para "A renovar". */
  async function voltarParaRenovar(c: Item) {
    if (c.cotadas > 0 && !window.confirm(`A cotação nº ${c.id} já tem ${c.cotadas} valor(es) lançado(s). Voltar para "A renovar" apaga a cotação e esses valores. Continuar?`)) return;
    setMudancas((m) => ({ ...m, [c.id]: 'removida' }));
    try {
      await api(`/api/cotacoes/${c.id}/renovacao`, { metodo: 'DELETE' });
      setErro(null);
      recarregar();
    } catch (e) {
      setMudancas((m) => Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== c.id)));
      setErro(mensagemDeErro(e));
    }
  }

  function soltar(coluna: Coluna) {
    const a = arrastando;
    setArrastando(null);
    setAlvo(null);
    if (!a || !dados) return;
    if (a.tipo === 'renovar') {
      const r = dados.renovar.find((x) => x.apoliceId === a.id);
      if (r && coluna === 'Em andamento') void renovar(r);
      else if (r && coluna !== 'renovar') setErro('Para renovar, arraste a apólice para "Em cotação".');
      return;
    }
    const c = itens.find((x) => x.id === a.id);
    if (!c) return;
    // Voltar para "A renovar": quem decide é o servidor (a tela pode estar com dados antigos —
    // usuário, 09/11/2026: tela aberta antes da atualização barrava uma renovação de verdade).
    if (coluna === 'renovar') void voltarParaRenovar(c);
    else void mudarStatus(c, coluna);
  }

  const itens = (dados?.itens ?? []).map((c) => (mudancas[c.id] ? { ...c, status: mudancas[c.id]! } : c));
  const paginas = dados ? Math.max(1, Math.ceil(dados.total / dados.tamanhoPagina)) : 1;
  const ps = dados?.porStatus;
  const abertas = itens.filter((c) => c.status === 'Em andamento' || c.status === 'Aguardando retorno').length;

  const abrirCotacao = (c: Item) => setAberta({ id: c.id, titulo: `Cotação nº ${c.id}`, descricao: `${c.cliente.nome} · ${c.ramo}` });

  const alvoDeArraste = (col: Coluna) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!arrastando) return;
      e.preventDefault();
      setAlvo(col);
    },
    onDragLeave: () => setAlvo((x) => (x === col ? null : x)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      soltar(col);
    },
  });

  const arrastavel = (a: Arrastado) => ({
    draggable: podeMudar,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `${a.tipo}:${a.id}`);
      setArrastando(a);
    },
    onDragEnd: () => {
      setArrastando(null);
      setAlvo(null);
    },
  });

  return (
    <div className={`painel${modo === 'quadro' ? ' painel--tela painel--quadro' : ''}`}>
      <CabecalhoPainel
        titulo="Cotações"
        descricao={
          dados
            ? modo === 'quadro'
              ? `${formatarInteiro(abertas)} abertas · ${formatarInteiro(dados.renovar.length)} a renovar`
              : status === 'renovar'
                ? `${formatarInteiro(dados.renovar.length)} ${dados.renovar.length === 1 ? 'apólice' : 'apólices'} a renovar`
                : `${formatarInteiro(dados.total)} ${dados.total === 1 ? 'cotação' : 'cotações'}${status ? ` · ${(ROTULO_STATUS[status] ?? status).toLowerCase()}` : ''}`
            : 'Cotações'
        }
      />

      <div className="cad-barra">
        <label className="sr-apenas" htmlFor="busca-cotacao">
          Buscar cotação
        </label>
        <input
          id="busca-cotacao"
          className="cad-barra__busca"
          type="search"
          placeholder="Cliente, CPF/CNPJ, nº da cotação ou da apólice…"
          value={busca}
          onChange={(e) => aoDigitar(e.target.value)}
          autoComplete="off"
        />
        {modo === 'lista' && (
          <select
            className="cad-barra__filtro"
            aria-label="Situação"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPagina(1);
            }}
          >
            <option value="renovar">A renovar{dados ? ` (${dados.renovar.length})` : ''}</option>
            <option value="Em andamento">Em cotação{ps ? ` (${ps['Em andamento']})` : ''}</option>
            <option value="Aguardando retorno">Aguardando retorno{ps ? ` (${ps['Aguardando retorno']})` : ''}</option>
            <option value="Fechada">Fechadas{ps ? ` (${ps.Fechada})` : ''}</option>
            <option value="Perdida">Perdidas{ps ? ` (${ps.Perdida})` : ''}</option>
            <option value="">Todas as situações</option>
          </select>
        )}
        <div className="cliente__filtro" role="group" aria-label="Exibir como">
          <button type="button" aria-pressed={modo === 'quadro'} className={modo === 'quadro' ? 'cliente__filtro--ativo' : ''} onClick={() => setModo('quadro')}>
            Quadro
          </button>
          <button type="button" aria-pressed={modo === 'lista'} className={modo === 'lista' ? 'cliente__filtro--ativo' : ''} onClick={() => setModo('lista')}>
            Lista
          </button>
        </div>
        {/* Na mesma linha da pesquisa (usuário, 09/11/2026): sobra mais altura para o quadro. */}
        {permissao?.incluir && (
          <button type="button" className="botao botao--primario cotacoes__nova" onClick={() => setNova(true)}>
            + Nova cotação
          </button>
        )}
      </div>

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      {modo === 'quadro' ? (
        <div className="kanban" aria-busy={carregando}>
          {COLUNAS.map((col) => {
            const cards = col.chave === 'renovar' ? [] : itens.filter((c) => c.status === col.chave);
            const qtd = col.chave === 'renovar' ? (dados?.renovar.length ?? 0) : cards.length;
            return (
              <section
                key={col.chave}
                className={`kanban__coluna kanban__coluna--${col.chave === 'renovar' ? 'renovar' : col.chave.replace(/\s+/g, '-')}${alvo === col.chave ? ' kanban__coluna--alvo' : ''}`}
                aria-label={col.titulo}
                {...alvoDeArraste(col.chave)}
              >
                <header className="kanban__cabecalho" title={col.dica}>
                  <h2>{col.titulo}</h2>
                  <span className="kanban__qtd">{qtd}</span>
                </header>
                <div className="kanban__cartoes">
                  {qtd === 0 && <p className="kanban__vazio">{col.dica}</p>}

                  {col.chave === 'renovar' &&
                    dados?.renovar.map((r) => {
                      const dias = diasAte(r.fimVigencia);
                      return (
                        <article
                          key={`r${r.apoliceId}`}
                          className={`kanban__cartao kanban__cartao--renovar${renovando === r.apoliceId ? ' kanban__cartao--arrastando' : ''}`}
                          {...arrastavel({ tipo: 'renovar', id: r.apoliceId })}
                          tabIndex={0}
                          title="Arraste para Em cotação para iniciar a renovação"
                        >
                          <div className="kanban__topo">
                            <span className="kanban__ramo">{r.ramo}</span>
                            <span className={`kanban__prazo${dias <= 15 ? ' kanban__prazo--urgente' : ''}`}>{dias <= 0 ? 'vence hoje' : `vence em ${dias} dia${dias > 1 ? 's' : ''}`}</span>
                          </div>
                          <strong className="kanban__cliente">{r.cliente.nome}</strong>
                          <span className="kanban__tipo">
                            {r.seguradora} · apólice {r.numero ?? '—'}
                          </span>
                          <div className="kanban__valor">
                            {r.premio !== null && <strong>{moeda.format(r.premio)}</strong>}
                            <small>fim {formatarData(r.fimVigencia)}</small>
                          </div>
                          {/* Rodapé compacto: ação à esquerda, grupo e responsável à direita. */}
                          <div className="kanban__rodape">
                            {permissao?.incluir ? (
                              <button type="button" className="kanban__link" disabled={renovando !== null} onClick={() => void renovar(r)}>
                                {renovando === r.apoliceId ? 'Abrindo…' : 'Iniciar renovação →'}
                              </button>
                            ) : (
                              <span />
                            )}
                            {/* Grupo de produção na dica das iniciais (no rodapé ficava cortado em tela menor). */}
                            {r.responsavel && (
                              <span className="kanban__resp" title={`${r.responsavel}${r.grupo ? ` · ${r.grupo}` : ''}`}>
                                {iniciais(r.responsavel)}
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}

                  {cards.map((c) => (
                    <article
                      key={c.id}
                      className={`kanban__cartao${arrastando?.tipo === 'cotacao' && arrastando.id === c.id ? ' kanban__cartao--arrastando' : ''}`}
                      {...arrastavel({ tipo: 'cotacao', id: c.id })}
                      tabIndex={0}
                      onClick={() => abrirCotacao(c)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') abrirCotacao(c);
                      }}
                      title="Ver os valores e as 3 melhores"
                    >
                      <div className="kanban__topo">
                        <span className="kanban__ramo">{c.ramo}</span>
                        <span className="kanban__num">nº {c.id}</span>
                      </div>
                      <strong className="kanban__cliente">{c.cliente.nome}</strong>
                      <span className="kanban__tipo">
                        {c.tipo} · {formatarData(c.data)}
                      </span>
                      <div className="kanban__valor">
                        {c.melhor ? (
                          <>
                            <strong>{moeda.format(c.melhor.premio)}</strong>
                            <small>{c.melhor.seguradora}</small>
                          </>
                        ) : (
                          <small className="texto-discreto">sem valores</small>
                        )}
                      </div>
                      <div className="kanban__rodape">
                        <span className="kanban__progresso" title={`${c.cotadas} de ${c.seguradoras} seguradoras com valor`}>
                          <span className="kanban__barra">
                            <span style={{ width: `${Math.min(100, (c.cotadas / 3) * 100)}%` }} />
                          </span>
                          {c.cotadas}/{c.seguradoras}
                        </span>
                        <span className="kanban__resp" title={c.responsavel}>
                          {iniciais(c.responsavel)}
                        </span>
                      </div>
                      {podeMudar && (
                        <div className="kanban__acoes" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                          {(ACOES[c.status] ?? []).map((a) => (
                            <button key={a.para} type="button" onClick={() => void mudarStatus(c, a.para)}>
                              {a.rotulo}
                            </button>
                          ))}
                          {(c.renovacao || c.tipo === 'Renovação') && (c.status === 'Em andamento' || c.status === 'Aguardando retorno') && (
                            <button type="button" onClick={() => void voltarParaRenovar(c)} title="Desfaz o início da renovação: a apólice volta para A renovar">
                              Voltar p/ A renovar
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        status === 'renovar' ? (
          /* Lista "A renovar": apólices vigentes que vencem em até 60 dias, sem cotação de renovação. */
          <div className="cad-tabela tabela-rolante" aria-busy={carregando}>
            <table className="tabela">
              <thead>
                <tr>
                  <th>Vence</th>
                  <th>Cliente</th>
                  <th>Ramo</th>
                  <th>Seguradora</th>
                  <th>Apólice</th>
                  <th className="tabela__num">Prêmio atual</th>
                  <th>Grupo</th>
                  <th>Responsável</th>
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {dados?.renovar.length === 0 && (
                  <tr>
                    <td colSpan={9} className="cad-vazio">
                      {termo ? `Nenhuma apólice a renovar para “${termo}”.` : 'Nenhuma apólice vencendo nos próximos 60 dias sem cotação de renovação.'}
                    </td>
                  </tr>
                )}
                {dados?.renovar.map((r) => {
                  const dias = diasAte(r.fimVigencia);
                  return (
                    <tr key={r.apoliceId}>
                      <td>
                        {formatarData(r.fimVigencia)}
                        <small className={`cotacoes__doc${dias <= 15 ? ' cotacoes__urgente' : ''}`}>{dias <= 0 ? 'hoje' : `em ${dias} dia${dias > 1 ? 's' : ''}`}</small>
                      </td>
                      <td className="clientes-lista__nome">
                        {r.cliente.nome}
                        <small className="cotacoes__doc tabela__mono">{formatarDocumento(r.cliente.documento)}</small>
                      </td>
                      <td>{r.ramo}</td>
                      <td>{r.seguradora}</td>
                      <td className="tabela__mono">{r.numero ?? '—'}</td>
                      <td className="tabela__num">{r.premio !== null ? moeda.format(r.premio) : '—'}</td>
                      <td>{r.grupo ?? '—'}</td>
                      <td>{r.responsavel ?? '—'}</td>
                      <td>
                        {permissao?.incluir && (
                          <button type="button" className="botao botao--discreto" disabled={renovando !== null} onClick={() => void renovar(r)}>
                            {renovando === r.apoliceId ? 'Abrindo…' : 'Iniciar renovação'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
        <>
          <div className="cad-tabela tabela-rolante" aria-busy={carregando}>
            <table className="tabela">
              <thead>
                <tr>
                  <th className="tabela__num">Nº</th>
                  <th>Data</th>
                  <th>Cliente</th>
                  <th>Ramo</th>
                  <th>Tipo</th>
                  <th className="tabela__num" title="Seguradoras com valor / seguradoras na cotação">
                    Cotadas
                  </th>
                  <th>Melhor valor</th>
                  <th>Situação</th>
                  <th>Responsável</th>
                </tr>
              </thead>
              <tbody>
                {dados?.itens.length === 0 && (
                  <tr>
                    <td colSpan={9} className="cad-vazio">
                      {termo ? `Nenhuma cotação encontrada para “${termo}”.` : 'Nenhuma cotação com esses filtros.'}
                    </td>
                  </tr>
                )}
                {itens.map((c) => (
                  <tr
                    key={c.id}
                    className="cad-linha--clicavel"
                    tabIndex={0}
                    onClick={() => abrirCotacao(c)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') abrirCotacao(c);
                    }}
                    title="Ver os valores e as 3 melhores"
                  >
                    <td className="tabela__num">{c.id}</td>
                    <td>{formatarData(c.data)}</td>
                    <td className="clientes-lista__nome">
                      {c.cliente.nome}
                      <small className="cotacoes__doc tabela__mono">{formatarDocumento(c.cliente.documento)}</small>
                    </td>
                    <td>{c.ramo}</td>
                    <td>{c.tipo}</td>
                    <td className="tabela__num">
                      {c.cotadas}/{c.seguradoras}
                    </td>
                    <td>
                      {c.melhor ? (
                        <span className="cotacoes__melhor">
                          <strong>{moeda.format(c.melhor.premio)}</strong> <small>{c.melhor.seguradora}</small>
                        </span>
                      ) : (
                        <span className="texto-discreto">aguardando valores</span>
                      )}
                    </td>
                    <td>
                      <span className={`etiqueta ${CLASSE_STATUS[c.status] ?? ''}`}>{ROTULO_STATUS[c.status] ?? c.status}</span>
                    </td>
                    <td>{c.responsavel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {dados && dados.total > 0 && (
            <div className="cad-rodape">
              <span className="texto-discreto">
                {formatarInteiro((pagina - 1) * dados.tamanhoPagina + 1)}–{formatarInteiro(Math.min(pagina * dados.tamanhoPagina, dados.total))} de {formatarInteiro(dados.total)}
              </span>
              {paginas > 1 && (
                <span className="cad-paginas">
                  <button type="button" className="botao botao--discreto" disabled={pagina <= 1 || carregando} onClick={() => setPagina((p) => p - 1)}>
                    Anterior
                  </button>
                  <span>
                    Página {pagina} de {paginas}
                  </span>
                  <button type="button" className="botao botao--discreto" disabled={pagina >= paginas || carregando} onClick={() => setPagina((p) => p + 1)}>
                    Próxima
                  </button>
                </span>
              )}
            </div>
          )}
        </>
        )
      )}

      <Modal
        aberto={aberta !== null}
        aoFechar={() => {
          setAberta(null);
          recarregar();
        }}
        titulo={aberta?.titulo ?? 'Cotação'}
        descricao={aberta?.descricao}
        tamanho="largo"
        alturaFixa
      >
        {aberta && (
          <CotacaoDetalhe
            ids={[aberta.id]}
            rotuloConcluir="Fechar"
            aoConcluir={() => {
              setAberta(null);
              recarregar();
            }}
          />
        )}
      </Modal>

      {/* + Nova cotação: o formulário do cadastro em modo cotação (CPF/CNPJ › contato › endereço › ramos a cotar; usuário, 09/11/2026). */}
      <ModalCliente
        modo="cotacao"
        aberto={nova}
        aoFechar={() => {
          setNova(false);
          recarregar();
        }}
        aoSalvar={recarregar}
      />
    </div>
  );
}
