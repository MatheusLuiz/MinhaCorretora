'use client';

import { useEffect, useId, useState } from 'react';

import { CamposSinistro, faltaNoSinistro, SINISTRO_VAZIO, type DadosSinistro } from '@/components/atendimentos/CamposSinistro';
import { classeStatus, rotuloCanal, rotuloStatus, STATUS, useOpcoesAtendimento } from '@/components/atendimentos/comum';
import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarTelefone, formatarDataHora } from '@/lib/formatos';

/**
 * Detalhe de um atendimento (lista de Atendimentos), separado POR ABAS como o cadastro de cliente
 * (usuário, 13/11/2026: "deve ser separado por aba"):
 *  - Atendimento: situação, cliente, produto, assunto, protocolo e detalhes;
 *  - Sinistro: o sinistro do atendimento — ou "Abrir sinistro" com o atendimento em aberto (o sinistro
 *    só nasce de dentro do atendimento);
 *  - Andamentos: novo andamento (anotação, situação, protocolo, nº do sinistro) e o histórico.
 */

export interface DetalheAtendimento {
  id: number;
  status: string;
  canal: string;
  assunto: string;
  descricao: string;
  dataHora: string;
  abertoPor: string;
  protocolo: string | null;
  encerradoEm: string | null;
  encerradoPor: string | null;
  cliente: { id: number; nome: string; documento: string; telefone: string | null };
  produto: { id: number; numero: string | null; seguradora: string; ramo: string; inicio: string | null; fim: string | null } | null;
  sinistro: {
    id: number;
    tipo: string;
    dataOcorrencia: string | null;
    local: string | null;
    descricao: string | null;
    numero: string | null;
    integracao: string | null;
    abertoEm: string;
    abertoPor: string;
  } | null;
  andamentos: { id: number; dataHora: string; usuario: string; texto: string | null; status: string | null }[];
}

const EM_ABERTO = ['aberto', 'em_andamento'];
const ABAS = ['Atendimento', 'Sinistro', 'Andamentos'] as const;

export function ModalAtendimento({
  id,
  aoFechar,
  aoMudar,
  podeEditar,
}: {
  id: number | null;
  aoFechar: () => void;
  aoMudar: () => void;
  podeEditar: boolean;
}): React.JSX.Element {
  const idAbas = useId();
  const opcoes = useOpcoesAtendimento();
  const [aba, setAba] = useState(0);
  const [d, setD] = useState<DetalheAtendimento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [status, setStatus] = useState('');
  const [protocolo, setProtocolo] = useState('');
  const [numeroSinistro, setNumeroSinistro] = useState('');
  const [novoSinistro, setNovoSinistro] = useState<DadosSinistro | null>(null);
  const [ocupado, setOcupado] = useState(false);

  function preencher(x: DetalheAtendimento) {
    setD(x);
    setStatus(x.status);
    setProtocolo(x.protocolo ?? '');
    setNumeroSinistro(x.sinistro?.numero ?? '');
    setTexto('');
    setNovoSinistro(null);
  }

  const [idAnterior, setIdAnterior] = useState(id);
  if (id !== idAnterior) {
    setIdAnterior(id);
    setD(null);
    setErro(null);
    setAba(0);
  }
  useEffect(() => {
    if (id === null) return;
    let cancelado = false;
    api<DetalheAtendimento>(`/api/atendimentos/${id}`)
      .then((x) => !cancelado && preencher(x))
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [id]);

  async function enviar(caminho: string, corpo: unknown) {
    setOcupado(true);
    setErro(null);
    try {
      preencher(await api<DetalheAtendimento>(caminho, { metodo: 'POST', corpo }));
      aoMudar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  function abrirSinistro() {
    if (!d || !novoSinistro) return;
    const falta = faltaNoSinistro(novoSinistro);
    if (falta) return setErro(falta);
    void enviar(`/api/atendimentos/${d.id}/sinistro`, { ...novoSinistro, tipoSinistroId: Number(novoSinistro.tipoSinistroId) });
  }

  const s = d?.sinistro;
  const aberto = !!d && EM_ABERTO.includes(d.status);
  const mudou =
    !!d && (!!texto.trim() || status !== d.status || protocolo.trim() !== (d.protocolo ?? '') || (!!s && numeroSinistro.trim() !== (s.numero ?? '')));
  // Rodapé: o botão da aba atual.
  const acao =
    aba === 2 && podeEditar
      ? {
          rotulo: ocupado ? 'Salvando…' : 'Registrar andamento',
          desabilitado: !mudou || ocupado,
          fazer: () => void enviar(`/api/atendimentos/${d!.id}/andamentos`, { texto, status, protocolo, ...(s ? { numeroSinistro } : {}) }),
        }
      : aba === 1 && novoSinistro
        ? { rotulo: ocupado ? 'Abrindo…' : 'Abrir sinistro', desabilitado: ocupado, fazer: abrirSinistro }
        : null;

  return (
    <Modal
      aberto={id !== null}
      aoFechar={aoFechar}
      titulo={d ? `Atendimento #${d.id} · ${d.assunto}` : 'Atendimento'}
      descricao={d ? `${d.cliente.nome} · aberto ${formatarDataHora(d.dataHora)} por ${d.abertoPor}` : undefined}
      tamanho="largo"
      alturaFixa
    >
      {!d && !erro && <p className="texto-discreto modal__conteudo">Carregando…</p>}
      {!d && erro && (
        <p className="alerta alerta--erro modal__conteudo" role="alert">
          {erro}
        </p>
      )}
      {d && (
        <div className="cliente atd-abas">
          <div className="cliente__abas" role="tablist" aria-label="Atendimento">
            {ABAS.map((rotulo, i) => (
              <button
                key={rotulo}
                type="button"
                role="tab"
                id={`${idAbas}-t${i}`}
                aria-controls={`${idAbas}-p${i}`}
                aria-selected={aba === i}
                className={`cliente__aba${aba === i ? ' cliente__aba--ativa' : ''}`}
                onClick={() => {
                  setErro(null);
                  setAba(i);
                }}
              >
                {rotulo}
                {i === 1 && s && <span className="etiqueta etiqueta--critico atd-abas__marca">{s.tipo}</span>}
                {i === 2 && <span className="cliente__qtd">{d.andamentos.length}</span>}
              </button>
            ))}
            <span className="atd-abas__status">
              <span className={`etiqueta ${classeStatus(d.status)}`}>{rotuloStatus(d.status)}</span>
            </span>
          </div>

          <div className="cliente__paineis">
            {/* ─── Atendimento ─── */}
            <section className="cliente__painel atd-abas__painel" role="tabpanel" id={`${idAbas}-p0`} aria-labelledby={`${idAbas}-t0`} hidden={aba !== 0}>
              <dl className="atd-detalhe__dados">
                <div>
                  <dt>Cliente</dt>
                  <dd>
                    {d.cliente.nome}
                    <small>
                      {formatarDocumento(d.cliente.documento)}
                      {d.cliente.telefone ? ` · ${formatarTelefone(d.cliente.telefone)}` : ''}
                    </small>
                  </dd>
                </div>
                <div>
                  <dt>Produto</dt>
                  <dd>
                    {d.produto ? (
                      <>
                        {d.produto.ramo} · {d.produto.seguradora}
                        <small>
                          {d.produto.numero ? `nº ${d.produto.numero} · ` : ''}
                          {formatarData(d.produto.inicio)} a {formatarData(d.produto.fim)}
                        </small>
                      </>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Assunto</dt>
                  <dd>
                    {d.assunto}
                    <small>por {rotuloCanal(d.canal)}</small>
                  </dd>
                </div>
                <div>
                  <dt>Protocolo</dt>
                  <dd>{d.protocolo ?? <span className="texto-discreto">—</span>}</dd>
                </div>
                <div>
                  <dt>Aberto</dt>
                  <dd>
                    {formatarDataHora(d.dataHora)}
                    <small>por {d.abertoPor}</small>
                  </dd>
                </div>
                {d.encerradoEm && (
                  <div>
                    <dt>Encerrado</dt>
                    <dd>
                      {formatarDataHora(d.encerradoEm)}
                      {d.encerradoPor && <small>por {d.encerradoPor}</small>}
                    </dd>
                  </div>
                )}
              </dl>
              <div className="cad-campo">
                <span className="atd-modal__rotulo">Detalhes</span>
                <p className="atd-detalhe__descricao">{d.descricao || <span className="texto-discreto">Sem detalhes.</span>}</p>
              </div>
            </section>

            {/* ─── Sinistro ─── */}
            <section className="cliente__painel atd-abas__painel" role="tabpanel" id={`${idAbas}-p1`} aria-labelledby={`${idAbas}-t1`} hidden={aba !== 1}>
              {s ? (
                <>
                  <dl className="atd-detalhe__dados">
                    <div>
                      <dt>Tipo</dt>
                      <dd>{s.tipo}</dd>
                    </div>
                    <div>
                      <dt>Ocorrência</dt>
                      <dd>
                        {formatarData(s.dataOcorrencia)}
                        {s.local && <small>{s.local}</small>}
                      </dd>
                    </div>
                    <div>
                      <dt>Nº na seguradora</dt>
                      <dd>
                        {s.numero ?? <span className="texto-discreto">—</span>}
                        <small>{s.integracao ? `Integração: ${s.integracao}` : 'Aviso feito por fora (integração em breve)'}</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Aberto</dt>
                      <dd>
                        {formatarDataHora(s.abertoEm)}
                        <small>por {s.abertoPor}</small>
                      </dd>
                    </div>
                  </dl>
                  <div className="cad-campo">
                    <span className="atd-modal__rotulo">O que aconteceu</span>
                    <p className="atd-detalhe__descricao">{s.descricao || <span className="texto-discreto">Sem descrição.</span>}</p>
                  </div>
                  <p className="texto-discreto atd-modal__dica">O nº do sinistro é atualizado na aba Andamentos.</p>
                </>
              ) : novoSinistro ? (
                <CamposSinistro valor={novoSinistro} aoMudar={(v) => (setNovoSinistro(v), setErro(null))} prefixo="det-sin" opcoes={opcoes} />
              ) : (
                <div className="atd-abas__vazio">
                  <p className="texto-discreto">Este atendimento não tem sinistro.</p>
                  {podeEditar &&
                    (aberto ? (
                      <button type="button" className="botao botao--primario" onClick={() => setNovoSinistro(SINISTRO_VAZIO)}>
                        + Abrir sinistro neste atendimento
                      </button>
                    ) : (
                      <p className="texto-discreto">
                        Atendimento encerrado: para abrir sinistro, volte a situação para &quot;Em andamento&quot; na aba Andamentos.
                      </p>
                    ))}
                </div>
              )}
            </section>

            {/* ─── Andamentos ─── */}
            <section className="cliente__painel atd-abas__painel" role="tabpanel" id={`${idAbas}-p2`} aria-labelledby={`${idAbas}-t2`} hidden={aba !== 2}>
              {podeEditar && (
                <div className="atd-andamento">
                  <label htmlFor="atd-texto" className="sr-apenas">
                    Novo andamento
                  </label>
                  <textarea
                    id="atd-texto"
                    rows={2}
                    maxLength={4000}
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    placeholder="Novo andamento: o que foi feito, retorno da seguradora…"
                  />
                  <div className="atd-andamento__linha">
                    <label className="atd-andamento__campo">
                      Situação
                      <select value={status} onChange={(e) => setStatus(e.target.value)}>
                        {STATUS.map((x) => (
                          <option key={x.valor} value={x.valor}>
                            {x.rotulo}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="atd-andamento__campo">
                      Protocolo
                      <input maxLength={60} value={protocolo} onChange={(e) => setProtocolo(e.target.value)} />
                    </label>
                    {s && (
                      <label className="atd-andamento__campo">
                        Nº do sinistro
                        <input maxLength={60} value={numeroSinistro} onChange={(e) => setNumeroSinistro(e.target.value)} />
                      </label>
                    )}
                  </div>
                </div>
              )}
              <ol className="atd-historico">
                {[...d.andamentos].reverse().map((a) => (
                  <li key={a.id} className="atd-historico__item">
                    <div className="atd-historico__topo">
                      {a.status && <span className={`etiqueta ${classeStatus(a.status)}`}>{rotuloStatus(a.status)}</span>}
                      <span className="texto-discreto">
                        {formatarDataHora(a.dataHora)} · {a.usuario}
                      </span>
                    </div>
                    {a.texto && <p className="atd-historico__texto">{a.texto}</p>}
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="cliente__rodape">
            {erro && (
              <p className="alerta alerta--erro cliente__erro" role="alert">
                {erro}
              </p>
            )}
            <div className="cad-acoes-form">
              <span className="cad-acoes-form__dica">{s ? 'Atendimento com sinistro' : aberto ? 'Atendimento em aberto' : 'Atendimento encerrado'}</span>
              {aba === 1 && novoSinistro && (
                <button type="button" className="botao botao--discreto" onClick={() => setNovoSinistro(null)} disabled={ocupado}>
                  Cancelar sinistro
                </button>
              )}
              <button type="button" className="botao botao--discreto" onClick={aoFechar}>
                Fechar
              </button>
              {acao && (
                <button type="button" className="botao botao--primario" disabled={acao.desabilitado} onClick={acao.fazer}>
                  {acao.rotulo}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
