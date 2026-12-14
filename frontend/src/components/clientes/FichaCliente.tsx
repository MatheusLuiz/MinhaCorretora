'use client';

/**
 * Abas da FICHA do cliente cadastrado (usuário, 11/11/2026: "ao abrir o cadastro do cliente não deve
 * ter a opção de cotação; deve ter a aba de apólices e de atendimento" + "uma aba para sinistros,
 * para integrar futuramente"). A cotação continua no Novo cliente e na "+ Nova cotação".
 *
 *  - Apólices: todas as apólices do cliente (mais recentes primeiro), com status, vigência, prêmio,
 *    grupo de produção, canal/local e quem fechou.
 *  - Atendimento: registrar atendimento (canal, assunto, descrição; quem atendeu = usuário logado) e a
 *    linha do tempo com atendimentos e cotações. A marcação de Especial (motivo) entra na linha do tempo; as ocorrências ficam nesta aba.
 *  - Financeiro (25/11/2026): parcelas pagas e a comissão de cada uma (extrato das seguradoras).
 *  - Sinistros: sem aba própria (usuário, 25/11/2026): o sinistro fica dentro do atendimento.
 * Atendimento só com PRODUTO ATIVO (usuário, 13/11/2026): o registro pede uma apólice vigente.
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { CANAIS, classeStatus, rotuloCanal, rotuloProduto, rotuloStatus, useOpcoesAtendimento, type ProdutoAtivo } from '@/components/atendimentos/comum';

import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDataHora, formatarMoeda } from '@/lib/formatos';

export interface Ficha {
  apolices: {
    id: number;
    numero: string | null;
    seguradora: string;
    ramo: string;
    tipo: string;
    status: string;
    efeito: string;
    inicio: string | null;
    fim: string | null;
    emitida: string | null;
    premioLiquido: number | null;
    premioTotal: number | null;
    grupo: string;
    canal: string | null;
    local: string | null;
    fechamento: string | null;
    zeroKm: boolean | null;
    /** Comissão prevista da apólice (prêmio líquido × % do extrato) */
    comissao: number | null;
    comissaoOrigem: string | null;
    origem: string;
    idOrigem: string | null;
    cadastradaEm: string;
    viaTeleport: boolean;
    renovaDe: { numero: string | null; seguradora: string } | null;
    cadastradaPor: string | null;
    /** 1ª parcela do Quiver (pendência do 1º pagamento): só apólices novas desde 16/11/2026 */
    primeiraParcela: { vencimento: string | null; forma: string | null; parcelas: number | null; status: string; resolvidaEm: string | null } | null;
    /** Cotação do sistema que virou esta apólice */
    cotacao: {
      id: number;
      premio: number | null;
      premioLiquido: number | null;
      comissaoPercentual: number | null;
      cocorretorPercentual: number | null;
      agenciamentoPercentual: number | null;
      parcelas: number | null;
      formaRecebimento: string | null;
      franquia: number | null;
      importanciaSegurada: number | null;
    } | null;
  }[];
  atendimentos: {
    id: number;
    dataHora: string;
    canal: string;
    assunto: string;
    descricao: string;
    atendente: string;
    status: string;
    protocolo: string | null;
    /** Sinistro do atendimento (o sinistro é sempre DE um atendimento) */
    sinistro: { dataOcorrencia: string | null; numero: string | null } | null;
  }[];
  /** Apólices vigentes: o atendimento é sempre de um produto ativo. */
  produtosAtivos: ProdutoAtivo[];
  cotacoes: {
    id: number;
    data: string | null;
    dataHora: string;
    status: string;
    ramo: string;
    tipo: string;
    responsavel: string;
    observacao: string;
    /** Seguradoras cotadas, da mais barata para a mais cara */
    seguradoras: { nome: string; premio: number | null; status: string }[];
    /** Apólice(s) que saíram desta cotação */
    apolices: { id: number; numero: string | null; seguradora: string; status: string; efeito: string }[];
  }[];
  /** Quando, por quem e por que o cliente foi marcado Especial (11/11/2026) */
  especial: { dataHora: string; motivo: string; por: string | null } | null;
}

/** Cor do status da apólice: ok (vigente), atencao (pendente), critico (cancelada), tranquilo (vencida/encerrada). */
export const marcaStatus = (efeito: string, status: string) =>
  /^cancel/i.test(status) ? 'critico' : efeito === 'vigente' ? 'ok' : efeito === 'pendente' ? 'atencao' : 'tranquilo';

export const classeApolice = (efeito: string, status: string) =>
  /^cancel/i.test(status) ? 'etiqueta--critico' : efeito === 'vigente' ? 'etiqueta--ok' : efeito === 'pendente' ? 'etiqueta--atencao' : 'etiqueta--tranquilo';

// ─────────── Apólices ───────────

/**
 * Filtro das apólices da ficha (usuário, 25/11/2026: "filtro para listar as ativas, inativas e etc").
 * Ativas = efeito vigente; Pendentes = efeito pendente; Inativas = efeito encerrada; e cada status
 * encerrado (Cancelada, Vencida...) também sozinho. Só aparece o filtro que tem apólice.
 */
type FiltroApolice = { chave: string; rotulo: string; passa: (a: Ficha['apolices'][number]) => boolean };
export function filtrosDeApolice(apolices: Ficha['apolices']): (FiltroApolice & { total: number })[] {
  const encerrados = [...new Set(apolices.filter((a) => a.efeito === 'encerrada').map((a) => a.status))].sort();
  const filtros: FiltroApolice[] = [
    { chave: 'todas', rotulo: 'Todas', passa: () => true },
    { chave: 'ativas', rotulo: 'Ativas', passa: (a) => a.efeito === 'vigente' },
    { chave: 'pendentes', rotulo: 'Pendentes', passa: (a) => a.efeito === 'pendente' },
    { chave: 'inativas', rotulo: 'Inativas', passa: (a) => a.efeito === 'encerrada' },
    // Um status sozinho só se separa algo das Inativas (2+ status encerrados).
    ...(encerrados.length > 1 ? encerrados.map((s) => ({ chave: `status:${s}`, rotulo: s, passa: (a: Ficha['apolices'][number]) => a.status === s })) : []),
  ];
  return filtros.map((f) => ({ ...f, total: apolices.filter(f.passa).length })).filter((f) => f.chave === 'todas' || f.total > 0);
}

/**
 * Aba SEGUROS da ficha (usuário, 25/11/2026: "renomeie a aba de apólices para seguros" + botão de nova
 * cotação). O filtro é escolhido no menu lateral. 5 colunas (status junto do nº) para caber sem cortar.
 */
export function AbaApolices({
  ficha,
  filtro,
  aoNovaCotacao,
  aoAbrir,
}: {
  ficha: Ficha | null;
  filtro: string;
  /** Clique na apólice: abre o detalhe (comissão, parcelamento e demais dados). */
  aoAbrir: (apoliceId: number) => void;
  /** Sem: o perfil não pode abrir cotação (o botão some). */
  aoNovaCotacao?: () => void;
}): React.JSX.Element {
  if (!ficha) return <p className="texto-discreto">Carregando…</p>;
  const vigentes = ficha.apolices.filter((a) => a.efeito === 'vigente').length;
  const filtros = filtrosDeApolice(ficha.apolices);
  const atual = filtros.find((f) => f.chave === filtro) ?? filtros[0]!;
  const lista = ficha.apolices.filter(atual.passa);
  return (
    <div className="cliente__secao">
      <div className="cliente__secao-cabeca">
        <h3 className="cliente__secao-titulo">
          {atual.chave === 'todas' ? 'Seguros' : `Seguros · ${atual.rotulo}`}{' '}
          <span className="texto-discreto ficha__resumo">
            {ficha.apolices.length} no total · {vigentes} vigente{vigentes === 1 ? '' : 's'}
          </span>
        </h3>
        {aoNovaCotacao && (
          <button type="button" className="botao botao--primario ficha__botao" onClick={aoNovaCotacao}>
            + Nova cotação
          </button>
        )}
      </div>
      {lista.length === 0 ? (
        <p className="texto-discreto">Nenhum seguro.</p>
      ) : (
        <div className="tabela-rolante ficha__tabela">
          <table className="tabela ficha__seguros">
            <thead>
              <tr>
                <th>Apólice · status</th>
                <th>Seguradora · ramo</th>
                <th>Vigência</th>
                <th>Produção · produtor</th>
                <th className="tabela__num">Prêmio líq.</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((a) => (
                <tr
                  key={a.id}
                  className="ficha__linha-clicavel"
                  tabIndex={0}
                  title="Ver comissão, parcelamento e demais dados"
                  onClick={() => aoAbrir(a.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), aoAbrir(a.id))}
                >
                  <td>
                    <span className="doc">{a.numero ?? 'sem número'}</span>
                    {/* Status como bolinha + texto (25/11/2026): a etiqueta com borda desalinhava e alargava a linha */}
                    <small className="ficha__sub ficha__sub--status">
                      <span className={`ficha__status ficha__status--${marcaStatus(a.efeito, a.status)}`}>{a.status}</span>
                      <span aria-hidden="true">·</span>
                      <span className="ficha__tipo">
                        {a.tipo}
                        {a.zeroKm === true ? ' · 0 km' : ''}
                      </span>
                    </small>
                  </td>
                  <td>
                    {a.seguradora}
                    <small className="ficha__sub">{a.ramo}</small>
                  </td>
                  <td className="ficha__nowrap">
                    {formatarData(a.inicio)}
                    <small className="ficha__sub">até {formatarData(a.fim)}</small>
                  </td>
                  <td>
                    {a.grupo}
                    {[a.canal, a.local].some((x) => x && x !== a.grupo) && (
                      <small className="ficha__sub">{[a.canal, a.local].filter((x) => x && x !== a.grupo).join(' · ')}</small>
                    )}
                    {a.fechamento && <small className="ficha__sub">{a.fechamento}</small>}
                  </td>
                  <td className="tabela__num">{a.premioLiquido === null ? '—' : formatarMoeda(a.premioLiquido)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * Seção COTAÇÕES da aba Seguros (usuário, 14/12/2026: "deve ter na aba de seguros a opção de cotações, para que
 * possa ver quais cotações foram feitas no cliente e qual virou apólice"). Item "Cotações" no menu lateral.
 */
export function SecaoCotacoes({
  ficha,
  aoAbrir,
  aoAbrirCotacao,
}: {
  ficha: Ficha | null;
  aoAbrir: (apoliceId: number) => void;
  /** Clique na cotação: abre o que foi feito nela (seguradoras, valores, situação). */
  aoAbrirCotacao: (cotacaoId: number) => void;
}): React.JSX.Element {
  if (!ficha) return <p className="texto-discreto">Carregando…</p>;
  const viraram = ficha.cotacoes.filter((c) => c.apolices.length).length;
  return (
    <div className="cliente__secao">
      <div className="cliente__secao-cabeca">
        <h3 className="cliente__secao-titulo">
          Cotações{' '}
          <span className="texto-discreto ficha__resumo">
            {ficha.cotacoes.length} no total · {viraram} virou apólice
          </span>
        </h3>
      </div>
      {ficha.cotacoes.length === 0 ? (
        <p className="texto-discreto">Nenhuma cotação feita no sistema para este cliente.</p>
      ) : (
        <div className="tabela-rolante ficha__tabela">
          <table className="tabela ficha__seguros">
            <thead>
              <tr>
                <th>Data · situação</th>
                <th>Ramo · responsável</th>
                <th>Seguradoras cotadas</th>
                <th>Virou apólice</th>
              </tr>
            </thead>
            <tbody>
              {ficha.cotacoes.map((c) => {
                const cotadas = c.seguradoras.filter((s) => s.premio !== null);
                const melhor = cotadas[0];
                return (
                  <tr
                    key={c.id}
                    className="ficha__linha-clicavel"
                    tabIndex={0}
                    title="Ver o que foi feito na cotação"
                    onClick={() => aoAbrirCotacao(c.id)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), aoAbrirCotacao(c.id))}
                  >
                    <td className="ficha__nowrap">
                      {formatarData(c.data)}
                      <small className="ficha__sub ficha__sub--status">
                        <span
                          className={`ficha__status ficha__status--${c.apolices.length || c.status === 'Fechada' ? 'ok' : c.status === 'Perdida' ? 'critico' : 'atencao'}`}
                        >
                          {c.status === 'Em andamento' ? 'Em cotação' : c.status}
                        </span>
                      </small>
                    </td>
                    <td>
                      {c.ramo}
                      <small className="ficha__sub">
                        {c.tipo} · {c.responsavel}
                      </small>
                    </td>
                    <td>
                      {c.seguradoras.length === 0
                        ? '—'
                        : `${c.seguradoras.length} seguradora${c.seguradoras.length === 1 ? '' : 's'}${cotadas.length < c.seguradoras.length ? ` (${cotadas.length} com valor)` : ''}`}
                      {melhor && (
                        <small className="ficha__sub" title={cotadas.map((s) => `${s.nome}: ${formatarMoeda(s.premio!)}`).join('\n')}>
                          melhor: {melhor.nome} · {formatarMoeda(melhor.premio!)}
                        </small>
                      )}
                    </td>
                    <td>
                      {c.apolices.length === 0 ? (
                        <span className="texto-discreto">não</span>
                      ) : (
                        c.apolices.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            className="ficha__link"
                            title="Ver a apólice"
                            onClick={(e) => {
                              e.stopPropagation();
                              aoAbrir(a.id);
                            }}
                          >
                            <span className="doc">{a.numero ?? 'sem número'}</span>
                            <small className="ficha__sub ficha__sub--status">
                              <span className={`ficha__status ficha__status--${marcaStatus(a.efeito, a.status)}`}>{a.status}</span>
                              <span aria-hidden="true">·</span>
                              <span>{a.seguradora}</span>
                            </small>
                          </button>
                        ))
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─────────── Atendimento ───────────

export function AbaAtendimento({
  clienteId,
  ficha,
  aoMudar,
  podeRegistrar,
  children,
}: {
  clienteId: number;
  ficha: Ficha | null;
  aoMudar: (f: Ficha) => void;
  podeRegistrar: boolean;
  /** Ocorrências, abaixo da linha do tempo. */
  children?: React.ReactNode;
}): React.JSX.Element {
  const VAZIO = { aberto: false, canal: 'telefone', assunto: '', descricao: '', produto: '' };
  const [novo, setNovo] = useState<{ aberto: boolean; canal: string; assunto: string; descricao: string; produto: string }>(VAZIO);
  const opcoes = useOpcoesAtendimento();
  const produtos = ficha?.produtosAtivos ?? [];
  const produtoEscolhido = novo.produto || (produtos.length === 1 ? String(produtos[0]!.id) : '');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function registrar() {
    if (!produtoEscolhido) {
      setErro('Escolha o produto (apólice vigente) do atendimento.');
      return;
    }
    if (!novo.assunto) {
      setErro('Escolha o assunto do atendimento.');
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      aoMudar(
        await api<Ficha>(`/api/clientes/${clienteId}/atendimentos`, {
          metodo: 'POST',
          corpo: { canal: novo.canal, assuntoId: Number(novo.assunto), descricao: novo.descricao, produtoId: Number(produtoEscolhido) },
        }),
      );
      setNovo(VAZIO);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  // Linha do tempo: atendimentos, cotações e a marcação de Especial, mais recentes primeiro.
  const eventos = ficha
    ? [
        ...ficha.atendimentos.map((a) => ({ chave: `a${a.id}`, quando: a.dataHora, tipo: 'atendimento' as const, a })),
        ...ficha.cotacoes.map((c) => ({ chave: `c${c.id}`, quando: c.dataHora, tipo: 'cotacao' as const, c })),
        ...(ficha.especial ? [{ chave: 'especial', quando: ficha.especial.dataHora, tipo: 'especial' as const, e: ficha.especial }] : []),
      ].sort((x, y) => y.quando.localeCompare(x.quando))
    : [];

  return (
    <>
      <div className="cliente__secao">
        <div className="cliente__secao-cabeca">
          <h3 className="cliente__secao-titulo">Atendimentos</h3>
          {podeRegistrar && !novo.aberto && ficha && produtos.length === 0 && (
            <span className="texto-discreto" title="Atendimento e sinistro só com produto ativo (apólice vigente)">
              Sem produto ativo: não dá para registrar atendimento
            </span>
          )}
          {podeRegistrar && !novo.aberto && produtos.length > 0 && (
            <button type="button" className="cot__link" onClick={() => setNovo((n) => ({ ...n, aberto: true }))}>
              + Registrar atendimento
            </button>
          )}
        </div>

        {novo.aberto && (
          <div className="ocorrencias__nova">
            <div className="cad-campo ocorrencias__descricao">
              <label htmlFor={`atd-produto-${clienteId}`}>
                Produto <span className="cad-campo__obrigatorio">*</span>
              </label>
              <select id={`atd-produto-${clienteId}`} value={produtoEscolhido} onChange={(e) => setNovo((n) => ({ ...n, produto: e.target.value }))}>
                {produtos.length > 1 && <option value="">Escolha a apólice vigente…</option>}
                {produtos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {rotuloProduto(p)}
                  </option>
                ))}
              </select>
            </div>
            <div className="cad-campo">
              <label htmlFor={`atd-canal-${clienteId}`}>Por onde</label>
              <select id={`atd-canal-${clienteId}`} value={novo.canal} onChange={(e) => setNovo((n) => ({ ...n, canal: e.target.value }))}>
                {CANAIS.map((c) => (
                  <option key={c.valor} value={c.valor}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="cad-campo">
              <label htmlFor={`atd-assunto-${clienteId}`}>
                Assunto <span className="cad-campo__obrigatorio">*</span>
              </label>
              {/* Assuntos cadastrados em Configurações › Atendimento (13/11/2026) */}
              <select id={`atd-assunto-${clienteId}`} value={novo.assunto} autoFocus onChange={(e) => setNovo((n) => ({ ...n, assunto: e.target.value }))}>
                <option value="">{opcoes ? 'Escolha o assunto…' : 'Carregando…'}</option>
                {opcoes?.assuntos.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="cad-campo ocorrencias__descricao">
              <label htmlFor={`atd-desc-${clienteId}`}>O que foi tratado</label>
              <textarea
                id={`atd-desc-${clienteId}`}
                rows={3}
                maxLength={4000}
                value={novo.descricao}
                onChange={(e) => setNovo((n) => ({ ...n, descricao: e.target.value }))}
              />
            </div>
            <div className="ocorrencias__acoes">
              <button
                type="button"
                className="botao botao--discreto"
                onClick={() => {
                  setNovo(VAZIO);
                  setErro(null);
                }}
              >
                Cancelar
              </button>
              <button type="button" className="botao botao--primario" disabled={ocupado} onClick={() => void registrar()}>
                {ocupado ? 'Registrando…' : 'Registrar'}
              </button>
            </div>
          </div>
        )}
        {erro && (
          <p className="alerta alerta--erro" role="alert">
            {erro}
          </p>
        )}

        {!ficha ? (
          <p className="texto-discreto">Carregando…</p>
        ) : eventos.length === 0 ? (
          <p className="texto-discreto">Nenhum atendimento ou cotação registrado.</p>
        ) : (
          <ul className="ocorrencias__lista">
            {eventos.map((e) =>
              e.tipo === 'especial' ? (
                <li key={e.chave} className="ocorrencias__item ficha__evento ficha__evento--especial">
                  <div className="ocorrencias__topo">
                    <span className="etiqueta etiqueta--critico">Especial</span>
                    <strong>Cliente marcado como Especial</strong>
                    <span className="texto-discreto ficha__quando">
                      {formatarDataHora(e.e.dataHora)}
                      {e.e.por ? ` · ${e.e.por}` : ''}
                    </span>
                  </div>
                  <p className="ocorrencias__texto">{e.e.motivo}</p>
                </li>
              ) : e.tipo === 'atendimento' ? (
                <li key={e.chave} className="ocorrencias__item ficha__evento ficha__evento--atendimento">
                  <div className="ocorrencias__topo">
                    <span className="etiqueta etiqueta--ok">{rotuloCanal(e.a.canal)}</span>
                    <strong>{e.a.assunto}</strong>
                    {e.a.sinistro && <span className="etiqueta etiqueta--critico">Sinistro</span>}
                    {e.a.status !== 'concluido' && <span className={`etiqueta ${classeStatus(e.a.status)}`}>{rotuloStatus(e.a.status)}</span>}
                    <span className="texto-discreto ficha__quando">
                      {formatarDataHora(e.a.dataHora)} · {e.a.atendente}
                    </span>
                  </div>
                  {e.a.descricao && <p className="ocorrencias__texto">{e.a.descricao}</p>}
                </li>
              ) : (
                <li key={e.chave} className="ocorrencias__item ficha__evento ficha__evento--cotacao">
                  <div className="ocorrencias__topo">
                    <span className="etiqueta etiqueta--tranquilo">Cotação</span>
                    <strong>
                      {e.c.ramo} · {e.c.tipo}
                    </strong>
                    <span className="etiqueta etiqueta--atencao">{e.c.status}</span>
                    <span className="texto-discreto ficha__quando">
                      {formatarData(e.c.data)} · {e.c.responsavel}
                    </span>
                  </div>
                  {e.c.observacao && <p className="ocorrencias__texto">{e.c.observacao}</p>}
                </li>
              ),
            )}
          </ul>
        )}
      </div>
      {children}
    </>
  );
}

// ─────────── Sinistros (seção do grupo Atendimento, 25/11/2026) ───────────

export function SecaoSinistros({ ficha }: { ficha: Ficha | null }): React.JSX.Element {
  // O sinistro é DO atendimento (usuário, 13/11/2026): aqui só a consulta; abre junto com o atendimento.
  const sinistros = ficha?.atendimentos.filter((a) => a.sinistro) ?? [];
  return (
    <div className="cliente__secao">
      <div className="cliente__secao-cabeca">
        <h3 className="cliente__secao-titulo">Sinistros</h3>
      </div>
      {!ficha ? (
        <p className="texto-discreto">Carregando…</p>
      ) : sinistros.length === 0 ? (
        <p className="texto-discreto">
          Nenhum sinistro. O sinistro é aberto dentro de um atendimento, em <Link href="/atendimentos">Atendimentos</Link>.
        </p>
      ) : (
        <ul className="ocorrencias__lista">
          {sinistros.map((x) => (
            <li key={x.id} className="ocorrencias__item ficha__evento ficha__evento--atendimento">
              <div className="ocorrencias__topo">
                <span className={`etiqueta ${classeStatus(x.status)}`}>{rotuloStatus(x.status)}</span>
                <strong>
                  <Link href={`/atendimentos?abrir=${x.id}`}>
                    #{x.id} · {x.assunto}
                  </Link>
                </strong>
                <span className="texto-discreto ficha__quando">
                  ocorrido em {formatarData(x.sinistro!.dataOcorrencia)}
                  {x.sinistro!.numero ? ` · sinistro nº ${x.sinistro!.numero}` : ''} · atendimento aberto {formatarDataHora(x.dataHora)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─────────── Financeiro ───────────

/** Uma parcela paga pelo cliente e a comissão que a seguradora pagou por ela (extrato da seguradora). */
export interface ParcelaPaga {
  id: number;
  apoliceId: number | null;
  apolice: string | null;
  seguradora: string;
  ramo: string | null;
  parcela: string | null;
  tipo: string | null;
  endosso: string | null;
  vencimento: string | null;
  pagaEm: string | null;
  premio: number | null;
  percentual: number | null;
  comissao: number;
  comissaoLiquida: number | null;
}

/** "0" com comissão total = parcela única; senão o número da parcela. */
export const rotuloParcela = (p: ParcelaPaga) => {
  const n = Number(p.parcela);
  if (p.parcela === null || p.parcela === '') return '—';
  if (n === 0) return /total/i.test(p.tipo ?? '') ? 'única' : '0';
  return Number.isFinite(n) ? `${n}ª` : p.parcela;
};
export const percentual = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`);

/** Parcelas pagas do cliente (carrega ao abrir a ficha: o menu lateral mostra a contagem). */
export function useFinanceiroCliente(clienteId: number | null): { parcelas: ParcelaPaga[] | null; erro: string | null } {
  const [estado, setEstado] = useState<{ id: number | null; parcelas: ParcelaPaga[] | null; erro: string | null }>({ id: null, parcelas: null, erro: null });
  useEffect(() => {
    if (clienteId === null) return;
    let cancelado = false;
    api<{ parcelas: ParcelaPaga[] }>(`/api/clientes/${clienteId}/financeiro`)
      .then((r) => !cancelado && setEstado({ id: clienteId, parcelas: r.parcelas, erro: null }))
      .catch((e) => !cancelado && setEstado({ id: clienteId, parcelas: null, erro: mensagemDeErro(e) }));
    return () => {
      cancelado = true;
    };
  }, [clienteId]);
  return estado.id === clienteId ? estado : { parcelas: null, erro: null };
}

export function AbaFinanceiro({ parcelas, erro }: { parcelas: ParcelaPaga[] | null; erro: string | null }): React.JSX.Element {
  // Usuário, 25/11/2026: "aba de financeiro onde exibe as parcelas pagas e as comissões pagas de cada parcela".

  // Agrupa por apólice (a do pagamento mais recente primeiro); dentro dela, a parcela mais recente primeiro.
  const grupos = new Map<string, ParcelaPaga[]>();
  for (const p of parcelas ?? []) {
    const chave = `${p.seguradora}|${p.apolice ?? ''}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), p]);
  }
  const total = (parcelas ?? []).reduce((s, p) => s + p.comissao, 0);

  return (
    <div className="cliente__secao">
      <div className="cliente__secao-cabeca">
        <h3 className="cliente__secao-titulo">
          Parcelas pagas e comissão{' '}
          {parcelas && parcelas.length > 0 && (
            <span className="texto-discreto ficha__resumo">
              {parcelas.length} parcela{parcelas.length === 1 ? '' : 's'} · {formatarMoeda(total)} de comissão
            </span>
          )}
        </h3>
      </div>
      {erro ? (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      ) : !parcelas ? (
        <p className="texto-discreto">Carregando…</p>
      ) : parcelas.length === 0 ? (
        <p className="texto-discreto">Nenhuma parcela paga nos extratos de comissão importados das seguradoras.</p>
      ) : (
        <div className="tabela-rolante ficha__tabela">
          <table className="tabela">
            <thead>
              <tr>
                <th>Apólice</th>
                <th>Parcela</th>
                <th>Paga em</th>
                <th className="tabela__num">Prêmio líq.</th>
                <th className="tabela__num">%</th>
                <th className="tabela__num">Comissão</th>
              </tr>
            </thead>
            <tbody>
              {[...grupos.values()].map((g) => {
                const soma = g.reduce((s, p) => s + p.comissao, 0);
                return g.map((p, i) => (
                  <tr key={p.id} className={i === 0 ? 'ficha__grupo' : undefined}>
                    {i === 0 && (
                      <td rowSpan={g.length}>
                        <span className="doc">{p.apolice ?? 'sem número'}</span>
                        <small className="ficha__sub">
                          {p.seguradora}
                          {p.ramo ? ` · ${p.ramo}` : ''}
                        </small>
                        <small className="ficha__sub">
                          {g.length} parcela{g.length === 1 ? '' : 's'} · {formatarMoeda(soma)}
                          {p.apoliceId === null ? ' · apólice não cadastrada' : ''}
                        </small>
                      </td>
                    )}
                    <td>
                      {rotuloParcela(p)}
                      {p.endosso && <small className="ficha__sub">endosso {p.endosso}</small>}
                    </td>
                    <td>{formatarData(p.pagaEm)}</td>
                    <td className="tabela__num">{p.premio === null ? '—' : formatarMoeda(p.premio)}</td>
                    <td className="tabela__num">{percentual(p.percentual)}</td>
                    <td className={`tabela__num${p.comissao < 0 ? ' ficha__estorno' : ''}`} title={p.tipo ?? undefined}>
                      {formatarMoeda(p.comissao)}
                      {p.comissaoLiquida !== null && <small className="ficha__sub">líq. {formatarMoeda(p.comissaoLiquida)}</small>}
                    </td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
