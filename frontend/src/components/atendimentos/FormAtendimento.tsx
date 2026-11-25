'use client';

import { useEffect, useId, useState } from 'react';

import { CamposSinistro, faltaNoSinistro, SINISTRO_VAZIO, type DadosSinistro } from '@/components/atendimentos/CamposSinistro';
import { CANAIS, formatarFim, useOpcoesAtendimento, type ProdutoAtivo } from '@/components/atendimentos/comum';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarTelefone } from '@/lib/formatos';

/**
 * Abrir atendimento — modal "Novo atendimento" (menu e lista). Separado POR ABAS, como o cadastro de
 * cliente (usuário, 13/11/2026: "deve ser separado por aba"):
 *
 *  1. Cliente e produto: busca o cliente (quem não tem PRODUTO ATIVO aparece, mas não pode ser
 *     escolhido) e escolhe a apólice vigente num cartão (escolher já leva para a aba 2);
 *  2. Atendimento: assunto CADASTRADO (Configurações › Atendimento › Assuntos), por onde, protocolo
 *     e detalhes;
 *  3. Sinistro (opcional): "Abrir sinistro neste atendimento" — já marcado quando o assunto abre
 *     sinistro (ex.: Aviso de sinistro). O sinistro é DO atendimento: não existe sinistro avulso.
 */

interface ClienteBusca {
  id: number;
  nome: string;
  documento: string;
  produtosAtivos: number;
}

/** Dados do cliente escolhido (GET /api/atendimentos/clientes/:id/produtos). */
interface DadosCliente {
  tipoPessoa: string;
  nascimento: string | null;
  telefone: string | null;
  whatsapp: boolean;
  email: string | null;
  situacao: string | null;
}

/** Linha "rótulo: valor" dos dados do cliente (como na Nova cotação); sem valor, não aparece. */
function Dado({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  if (valor === null || valor === undefined || valor === '') return null;
  return (
    <div className="nova-cot__dado">
      <dt>{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

const ABAS = ['Cliente e produto', 'Atendimento', 'Sinistro'] as const;

export function FormAtendimento({ aoCriar, aoCancelar }: { aoCriar: (a: { id: number }) => void; aoCancelar?: () => void }): React.JSX.Element {
  const id = useId();
  const opcoes = useOpcoesAtendimento();
  const [passo, setPasso] = useState(0);
  const [busca, setBusca] = useState('');
  const [resultados, setResultados] = useState<ClienteBusca[] | null>(null);
  const [cliente, setCliente] = useState<{ id: number; nome: string; documento: string } | null>(null);
  const [dados, setDados] = useState<DadosCliente | null>(null);
  const [produtos, setProdutos] = useState<ProdutoAtivo[] | null>(null);
  const [produto, setProduto] = useState<number | null>(null);
  const [assuntoId, setAssuntoId] = useState('');
  const [canal, setCanal] = useState('telefone');
  const [descricao, setDescricao] = useState('');
  const [protocolo, setProtocolo] = useState('');
  const [comSinistro, setComSinistro] = useState(false);
  const [sinistro, setSinistro] = useState<DadosSinistro>(SINISTRO_VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // Busca com pausa de digitação.
  useEffect(() => {
    if (cliente) return;
    const termo = busca.trim();
    if (termo.length < 2) {
      setResultados(null);
      return;
    }
    let cancelado = false;
    const t = setTimeout(() => {
      api<{ itens: ClienteBusca[] }>(`/api/atendimentos/clientes?busca=${encodeURIComponent(termo)}`)
        .then((r) => !cancelado && setResultados(r.itens))
        .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [busca, cliente]);

  async function escolher(c: ClienteBusca) {
    setErro(null);
    setCliente({ id: c.id, nome: c.nome, documento: c.documento });
    setProdutos(null);
    try {
      const r = await api<{ cliente: DadosCliente; produtos: ProdutoAtivo[] }>(`/api/atendimentos/clientes/${c.id}/produtos`);
      setDados(r.cliente);
      setProdutos(r.produtos);
      setProduto(r.produtos.length === 1 ? r.produtos[0]!.id : null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  function trocarCliente() {
    setCliente(null);
    setDados(null);
    setProdutos(null);
    setProduto(null);
    setErro(null);
  }

  function escolherProduto(p: number) {
    setProduto(p);
    setErro(null);
    setPasso(1);
  }

  function escolherAssunto(v: string) {
    setAssuntoId(v);
    // Assunto que abre sinistro (ex.: Aviso de sinistro) já marca o sinistro.
    if (opcoes?.assuntos.find((a) => String(a.id) === v)?.abreSinistro) setComSinistro(true);
  }

  const pronto = !!cliente && !!produto;

  /** Vai para a aba `alvo`: as abas 2 e 3 só com cliente e produto escolhidos. */
  function irPara(alvo: number) {
    if (alvo > 0 && !pronto) {
      setErro('Escolha o cliente e o produto (apólice vigente) primeiro.');
      setPasso(0);
      return;
    }
    setErro(null);
    setPasso(alvo);
  }

  async function salvar() {
    setErro(null);
    if (!pronto) return irPara(0);
    if (!assuntoId) {
      setPasso(1);
      return setErro('Escolha o assunto do atendimento.');
    }
    const falta = comSinistro ? faltaNoSinistro(sinistro) : null;
    if (falta) {
      setPasso(2);
      return setErro(falta);
    }
    setOcupado(true);
    try {
      const r = await api<{ id: number }>('/api/atendimentos', {
        metodo: 'POST',
        corpo: {
          clienteId: cliente!.id,
          produtoId: produto,
          assuntoId: Number(assuntoId),
          canal,
          descricao,
          protocolo,
          sinistro: comSinistro ? { ...sinistro, tipoSinistroId: Number(sinistro.tipoSinistroId) } : undefined,
        },
      });
      aoCriar(r);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const assunto = opcoes?.assuntos.find((a) => String(a.id) === assuntoId);
  const feita = [pronto, !!assuntoId, comSinistro && !faltaNoSinistro(sinistro)];
  const produtoEscolhido = produtos?.find((p) => p.id === produto);

  return (
    <div className="cliente atd-abas">
      <div className="cliente__abas" role="tablist" aria-label="Etapas do atendimento">
        {ABAS.map((rotulo, i) => (
          <button
            key={rotulo}
            type="button"
            role="tab"
            id={`${id}-t${i}`}
            aria-controls={`${id}-p${i}`}
            aria-selected={passo === i}
            className={`cliente__aba${passo === i ? ' cliente__aba--ativa' : ''}${feita[i] && passo !== i ? ' cliente__aba--feita' : ''}`}
            onClick={() => irPara(i)}
          >
            <span className="cliente__aba-numero" aria-hidden="true">
              {feita[i] && passo !== i ? '✓' : i + 1}
            </span>
            {rotulo}
            {i === 2 && <span className="texto-discreto atd-abas__opcional">{comSinistro ? '' : '(opcional)'}</span>}
          </button>
        ))}
      </div>

      {/* Resumo do que já foi escolhido, nas abas 2 e 3 */}
      {passo > 0 && cliente && produtoEscolhido && (
        <div className="atd-abas__resumo">
          <strong>{cliente.nome}</strong>
          <span className="texto-discreto">
            {produtoEscolhido.ramo} · {produtoEscolhido.seguradora}
            {produtoEscolhido.numero ? ` · nº ${produtoEscolhido.numero}` : ''}
          </span>
          <button type="button" className="cot__link" onClick={() => setPasso(0)}>
            Trocar
          </button>
        </div>
      )}

      <div className="cliente__paineis">
        {/* ─── 1. Cliente e produto ─── */}
        <section className="cliente__painel atd-abas__painel" role="tabpanel" id={`${id}-p0`} aria-labelledby={`${id}-t0`} hidden={passo !== 0}>
          {/* Mesmo desenho da Nova cotação; aqui só cliente JÁ cadastrado (usuário, 13/11/2026: cadastrar
              cliente é "dentro de cotação apenas"). */}
          {!cliente ? (
            <div className="cliente__secao">
              <h3 className="cliente__secao-titulo">Quem é o cliente?</h3>
              <div className="cliente__busca">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                <input
                  id="atd-busca"
                  type="search"
                  aria-label="Buscar cliente"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Nome, CPF/CNPJ, telefone ou nº da apólice…"
                  autoFocus
                  autoComplete="off"
                />
              </div>
              {resultados && (
                <ul className="nova-cot__achados">
                  {resultados.map((c) => (
                    <li key={c.id}>
                      <button type="button" className="atd-achado" disabled={!c.produtosAtivos} onClick={() => void escolher(c)}>
                        <span className="atd-form__cliente-nome">
                          <strong>{c.nome}</strong>
                          <small className="tabela__mono">{formatarDocumento(c.documento)}</small>
                        </span>
                        <span className={c.produtosAtivos ? 'etiqueta etiqueta--ok' : 'etiqueta etiqueta--tranquilo'}>
                          {c.produtosAtivos
                            ? `${c.produtosAtivos} produto${c.produtosAtivos === 1 ? '' : 's'} ativo${c.produtosAtivos === 1 ? '' : 's'}`
                            : 'sem produto ativo'}
                        </span>
                      </button>
                    </li>
                  ))}
                  {resultados.length === 0 && <li className="texto-discreto nova-cot__nenhum">Nenhum cliente encontrado.</li>}
                </ul>
              )}
              <p className="cad-campo__ajuda">Só clientes já cadastrados e com produto ativo (apólice vigente). Cliente novo é cadastrado na Nova cotação.</p>
            </div>
          ) : (
            <>
              <div className="nova-cot__cliente">
                <div>
                  <strong>{cliente.nome}</strong>
                  <small className="tabela__mono">{formatarDocumento(cliente.documento)}</small>
                </div>
                <span className="nova-cot__acoes">
                  <button type="button" className="botao botao--discreto" onClick={trocarCliente}>
                    Trocar cliente
                  </button>
                </span>
              </div>
              {dados && (
                <div className="cliente__secao">
                  <h3 className="cliente__secao-titulo">Dados do cliente</h3>
                  <dl className="nova-cot__dados">
                    <Dado rotulo="Tipo" valor={dados.tipoPessoa === 'PJ' ? 'Pessoa jurídica' : 'Pessoa física'} />
                    <Dado rotulo="Situação" valor={dados.situacao ?? 'Ainda não é cliente'} />
                    <Dado rotulo="Nascimento" valor={dados.nascimento ? formatarData(dados.nascimento) : null} />
                    <Dado rotulo="Telefone" valor={dados.telefone ? `${formatarTelefone(dados.telefone)}${dados.whatsapp ? ' (WhatsApp)' : ''}` : null} />
                    <Dado rotulo="E-mail" valor={dados.email} />
                  </dl>
                </div>
              )}
              {!produtos ? (
                <p className="texto-discreto">Carregando produtos…</p>
              ) : produtos.length === 0 ? (
                <p className="alerta alerta--erro" role="alert">
                  Sem produto ativo (apólice vigente): não é possível abrir atendimento.
                </p>
              ) : (
                <div className="cliente__secao">
                  <h3 className="cliente__secao-titulo">
                    Produto do atendimento <span className="cad-campo__obrigatorio">*</span>
                  </h3>
                  <div className="atd-produtos" role="radiogroup" aria-label="Produto">
                    {produtos.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={produto === p.id}
                        className={`atd-produto${produto === p.id ? ' atd-produto--ativo' : ''}`}
                        onClick={() => escolherProduto(p.id)}
                      >
                        <strong>
                          {p.ramo} · {p.seguradora}
                        </strong>
                        <small>
                          {p.numero ? `nº ${p.numero} · ` : ''}vigente até {formatarFim(p.fim)}
                        </small>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* ─── 2. Atendimento ─── */}
        <section className="cliente__painel atd-abas__painel" role="tabpanel" id={`${id}-p1`} aria-labelledby={`${id}-t1`} hidden={passo !== 1}>
          <div className="cad-campo">
            <label htmlFor="atd-assunto">
              Assunto <span className="cad-campo__obrigatorio">*</span>
            </label>
            <select id="atd-assunto" value={assuntoId} onChange={(e) => escolherAssunto(e.target.value)}>
              <option value="">{opcoes ? 'Escolha o assunto…' : 'Carregando…'}</option>
              {opcoes?.assuntos.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
            {assunto?.descricao && <small className="texto-discreto">{assunto.descricao}</small>}
            {assunto?.abreSinistro && <small className="texto-discreto">Este assunto abre sinistro: preencha a aba Sinistro.</small>}
          </div>
          <div className="atd-modal__linha">
            <div className="cad-campo">
              <span className="atd-modal__rotulo" id={`${id}-canal`}>
                Por onde
              </span>
              <div className="atd-canais" role="radiogroup" aria-labelledby={`${id}-canal`}>
                {CANAIS.map((c) => (
                  <button
                    key={c.valor}
                    type="button"
                    role="radio"
                    aria-checked={canal === c.valor}
                    className={`atd-canal${canal === c.valor ? ' atd-canal--ativo' : ''}`}
                    onClick={() => setCanal(c.valor)}
                  >
                    {c.rotulo}
                  </button>
                ))}
              </div>
            </div>
            <div className="cad-campo">
              <label htmlFor="atd-protocolo">Protocolo</label>
              <input id="atd-protocolo" maxLength={60} value={protocolo} onChange={(e) => setProtocolo(e.target.value)} placeholder="Na seguradora" />
            </div>
          </div>
          <div className="cad-campo">
            <label htmlFor="atd-descricao">Detalhes</label>
            <textarea
              id="atd-descricao"
              rows={4}
              maxLength={4000}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="O que o cliente pediu / informou…"
            />
          </div>
        </section>

        {/* ─── 3. Sinistro (opcional) ─── */}
        <section className="cliente__painel atd-abas__painel" role="tabpanel" id={`${id}-p2`} aria-labelledby={`${id}-t2`} hidden={passo !== 2}>
          <label className="atd-form__marcar">
            <input type="checkbox" checked={comSinistro} onChange={(e) => setComSinistro(e.target.checked)} />
            Abrir sinistro neste atendimento
          </label>
          {comSinistro ? (
            <CamposSinistro valor={sinistro} aoMudar={(v) => (setSinistro(v), setErro(null))} prefixo="atd-sin" opcoes={opcoes} />
          ) : (
            <p className="texto-discreto atd-modal__dica">
              O sinistro é sempre de um atendimento: marque acima para abri-lo junto, ou abra depois, de dentro do atendimento.
            </p>
          )}
          <p className="texto-discreto atd-modal__dica">O aviso à seguradora ainda é feito por fora; a integração direta com as seguradoras vem depois.</p>
        </section>
      </div>

      <div className="cliente__rodape">
        {erro && (
          <p className="alerta alerta--erro cliente__erro" role="alert">
            {erro}
          </p>
        )}
        <div className="cad-acoes-form">
          <span className="cad-acoes-form__dica">
            Etapa {passo + 1} de {ABAS.length} · <span className="cad-campo__obrigatorio">*</span> obrigatório
          </span>
          {aoCancelar && (
            <button type="button" className="botao botao--discreto" onClick={aoCancelar} disabled={ocupado}>
              Cancelar
            </button>
          )}
          {passo > 0 && (
            <button type="button" className="botao botao--discreto" onClick={() => irPara(passo - 1)} disabled={ocupado}>
              Voltar
            </button>
          )}
          {passo < ABAS.length - 1 && (
            <button
              type="button"
              className={`botao ${passo === 0 ? 'botao--primario' : 'botao--discreto'}`}
              onClick={() => irPara(passo + 1)}
              disabled={ocupado}
            >
              Próximo
            </button>
          )}
          {passo > 0 && (
            <button type="button" className="botao botao--primario" disabled={!pronto || ocupado} onClick={() => void salvar()}>
              {ocupado ? 'Abrindo…' : comSinistro ? 'Abrir atendimento e sinistro' : 'Abrir atendimento'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
