'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { ModalCliente } from '@/components/clientes/ModalCliente';
import { CotacaoDetalhe } from '@/components/cotacoes/CotacaoDetalhe';
import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarTelefone } from '@/lib/formatos';
import { normalizar } from '@/lib/texto';
import { Dado } from '@/components/Dado';

/**
 * Nova cotação (tela Clientes › Cotações; usuário, 09/11/2026). Diferente do
 * cadastro de cliente: o foco é a cotação. Em ABAS:
 *   1. Cliente — busca por nome ou CPF/CNPJ e mostra os dados do cliente
 *      (cliente novo: "Cadastrar cliente" abre o cadastro completo);
 *   2. Endereço e contato — endereço, telefones e e-mails do cadastro
 *      (só exibição; "Editar cadastro" abre a ficha para corrigir);
 *   3. Ramos a cotar — tipo, observação, ramos e as seguradoras de cada ramo
 *      (já vêm marcadas as que operam o ramo, para sair com as 3 melhores).
 * "Abrir cotação" segue direto para os valores.
 */

interface Opcoes {
  ramos: { id: number; nome: string; descricao: string | null }[];
  tiposSeguro: { id: number; nome: string }[];
  seguradoras: { id: number; nome: string; ramos: number[] }[];
  gruposCliente: { id: number; nome: string }[];
  podeCotar: boolean;
}

/** Ficha do cliente (GET /api/clientes/:id), só o que a cotação mostra. */
interface Ficha {
  id: number;
  nome: string;
  documento: string;
  tipoPessoa: 'PF' | 'PJ';
  grupoClienteId: number;
  situacao: { nome: string } | null;
  dataNascimento: string;
  sexo: string;
  estadoCivil: string;
  profissao: string;
  nomeFantasia: string;
  responsavel: string;
  observacao: string;
  telefones: { tipo: string; numero: string; whatsapp: boolean; principal: boolean }[];
  emails: { email: string; principal: boolean }[];
  endereco: { cep: string; tipo: string; logradouro: string; bairro: string; municipio: string; uf: string; numero: string; complemento: string } | null;
  ramos: number[];
}

interface Achado {
  id: number;
  nome: string;
  documento: string;
}

const PASSOS = ['Cliente', 'Endereço e contato', 'Ramos a cotar'] as const;

const ESTADO_CIVIL: Record<string, string> = {
  solteiro: 'Solteiro(a)',
  casado: 'Casado(a)',
  uniao_estavel: 'União estável',
  divorciado: 'Divorciado(a)',
  separado: 'Separado(a)',
  viuvo: 'Viúvo(a)',
};
const SEXO: Record<string, string> = { M: 'Masculino', F: 'Feminino', masculino: 'Masculino', feminino: 'Feminino' };

export function ModalNovaCotacao({ aberto, aoFechar, aoCriar }: { aberto: boolean; aoFechar: () => void; aoCriar: () => void }): React.JSX.Element {
  const id = useId();
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [passo, setPasso] = useState(0);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [carregandoFicha, setCarregandoFicha] = useState(false);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [achados, setAchados] = useState<Achado[] | null>(null);
  /** Ficha do cliente aberta: 'novo' = cadastro; número = edição. */
  const [fichaAberta, setFichaAberta] = useState<'novo' | number | null>(null);
  const [tipoSeguroId, setTipoSeguroId] = useState('');
  const [observacao, setObservacao] = useState('');
  const [buscaRamo, setBuscaRamo] = useState('');
  /** ramoId -> seguradoras marcadas */
  const [ramos, setRamos] = useState<Record<number, number[]>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [criadas, setCriadas] = useState<number[] | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!aberto || opcoes) return;
    let cancelado = false;
    api<Opcoes>('/api/clientes/opcoes')
      .then((o) => {
        if (cancelado) return;
        setOpcoes(o);
        setTipoSeguroId((t) => t || (o.tiposSeguro[0] ? String(o.tiposSeguro[0].id) : ''));
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [aberto, opcoes]);

  function fechar() {
    if (temporizador.current) clearTimeout(temporizador.current);
    setPasso(0);
    setFicha(null);
    setBuscaCliente('');
    setAchados(null);
    setObservacao('');
    setBuscaRamo('');
    setRamos({});
    setErro(null);
    setCriadas(null);
    aoFechar();
  }

  async function escolherCliente(clienteId: number) {
    setErro(null);
    setCarregandoFicha(true);
    try {
      setFicha(await api<Ficha>(`/api/clientes/${clienteId}`));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregandoFicha(false);
    }
  }

  function aoDigitarCliente(valor: string) {
    setBuscaCliente(valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    const termo = valor.trim();
    if (termo.length < 3) {
      setAchados(null);
      return;
    }
    temporizador.current = setTimeout(() => {
      api<{ itens: Achado[] }>(`/api/clientes?${new URLSearchParams({ busca: termo })}`)
        .then((r) => setAchados(r.itens.slice(0, 8).map((c) => ({ id: c.id, nome: c.nome, documento: c.documento }))))
        .catch((e) => setErro(mensagemDeErro(e)));
    }, 300);
  }

  function irPara(alvo: number) {
    if (alvo > 0 && !ficha) {
      setPasso(0);
      setErro('Escolha o cliente da cotação.');
      return;
    }
    setErro(null);
    setPasso(alvo);
  }

  function alternarRamo(ramoId: number) {
    setErro(null);
    setRamos((r) => {
      if (r[ramoId]) return Object.fromEntries(Object.entries(r).filter(([k]) => Number(k) !== ramoId));
      // Já marca as seguradoras que operam o ramo: quanto mais cotadas, melhores as 3 melhores.
      return { ...r, [ramoId]: (opcoes?.seguradoras ?? []).filter((s) => s.ramos.includes(ramoId)).map((s) => s.id) };
    });
  }

  function alternarSeguradora(ramoId: number, seguradoraId: number) {
    setRamos((r) => ({ ...r, [ramoId]: r[ramoId]!.includes(seguradoraId) ? r[ramoId]!.filter((x) => x !== seguradoraId) : [...r[ramoId]!, seguradoraId] }));
  }

  async function abrir() {
    const marcados = Object.keys(ramos).map(Number);
    if (!ficha) return irPara(0);
    if (!tipoSeguroId) return setErro('Informe o tipo (Novo/Renovação).');
    if (!marcados.length) return setErro('Marque ao menos um ramo para cotar.');
    setErro(null);
    setSalvando(true);
    try {
      const r = await api<{ ids: number[] }>('/api/cotacoes', {
        metodo: 'POST',
        corpo: {
          pessoaId: ficha.id,
          tipoSeguroId: Number(tipoSeguroId),
          observacao,
          ramos: marcados.map((ramoId) => ({ ramoId, seguradoras: ramos[ramoId] })),
        },
      });
      setCriadas(r.ids);
      aoCriar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }

  if (criadas) {
    return (
      <Modal
        aberto={aberto}
        aoFechar={fechar}
        titulo="Cotação"
        descricao={`${ficha?.nome ?? ''} · veículo e valores das seguradoras`}
        tamanho="largo"
        alturaFixa
      >
        <CotacaoDetalhe
          ids={criadas}
          aoConcluir={fechar}
          aviso={
            <p className="alerta alerta--sucesso" role="status">
              {criadas.length === 1 ? 'Cotação aberta' : `${criadas.length} cotações abertas`} para <strong>{ficha?.nome}</strong>. Agora informe o valor de
              cada seguradora.
            </p>
          }
        />
      </Modal>
    );
  }

  const termo = normalizar(buscaRamo.trim());
  const ramosVisiveis = (opcoes?.ramos ?? []).filter((r) => !termo || normalizar(`${r.nome} ${r.descricao ?? ''}`).includes(termo));
  const marcados = Object.keys(ramos).map(Number);
  const en = ficha?.endereco;
  const ultimo = PASSOS.length - 1;

  return (
    <>
      <Modal
        aberto={aberto && fichaAberta === null}
        aoFechar={fechar}
        titulo="Nova cotação"
        descricao={ficha ? `${ficha.nome} · ${formatarDocumento(ficha.documento)}` : 'Comece pelo cliente.'}
        tamanho="largo"
        alturaFixa
      >
        <div className="cliente">
          <div className="cliente__abas" role="tablist" aria-label="Etapas da cotação">
            {PASSOS.map((p, i) => (
              <button
                key={p}
                type="button"
                role="tab"
                id={`${id}-t${i}`}
                aria-controls={`${id}-p${i}`}
                aria-selected={passo === i}
                className={`cliente__aba${passo === i ? ' cliente__aba--ativa' : ''}${i < passo ? ' cliente__aba--feita' : ''}`}
                onClick={() => irPara(i)}
              >
                <span className="cliente__aba-numero" aria-hidden="true">
                  {i < passo ? '✓' : i + 1}
                </span>
                {p}
                {i === 2 && marcados.length > 0 && <span className="cliente__qtd">{marcados.length}</span>}
              </button>
            ))}
          </div>

          <div className="cliente__paineis nova-cot">
            {opcoes && !opcoes.podeCotar && <p className="alerta alerta--aviso">Seu perfil não tem permissão para abrir cotações.</p>}

            {/* ─── 1. Cliente ─── */}
            <section className="cliente__painel" role="tabpanel" id={`${id}-p0`} aria-labelledby={`${id}-t0`} hidden={passo !== 0}>
              {ficha ? (
                <>
                  <div className="nova-cot__cliente">
                    <div>
                      <strong>{ficha.nome}</strong>
                      <small className="tabela__mono">{formatarDocumento(ficha.documento)}</small>
                    </div>
                    <span className="nova-cot__acoes">
                      <button type="button" className="botao botao--discreto" onClick={() => setFichaAberta(ficha.id)}>
                        Editar cadastro
                      </button>
                      <button type="button" className="botao botao--discreto" onClick={() => setFicha(null)}>
                        Trocar cliente
                      </button>
                    </span>
                  </div>
                  <div className="cliente__secao">
                    <h3 className="cliente__secao-titulo">Dados do cliente</h3>
                    <dl className="nova-cot__dados">
                      <Dado rotulo="Tipo" valor={ficha.tipoPessoa === 'PJ' ? 'Pessoa jurídica' : 'Pessoa física'} />
                      <Dado rotulo="Situação" valor={ficha.situacao?.nome ?? 'Ainda não é cliente'} />
                      <Dado rotulo="Grupo" valor={opcoes?.gruposCliente.find((g) => g.id === ficha.grupoClienteId)?.nome} />
                      {ficha.tipoPessoa === 'PF' ? (
                        <>
                          <Dado rotulo="Nascimento" valor={formatarData(ficha.dataNascimento || null)} />
                          <Dado rotulo="Sexo" valor={SEXO[ficha.sexo] ?? ficha.sexo} />
                          <Dado rotulo="Estado civil" valor={ESTADO_CIVIL[ficha.estadoCivil] ?? ficha.estadoCivil} />
                          <Dado rotulo="Profissão" valor={ficha.profissao} />
                        </>
                      ) : (
                        <>
                          <Dado rotulo="Nome fantasia" valor={ficha.nomeFantasia} />
                          <Dado rotulo="Responsável" valor={ficha.responsavel} />
                        </>
                      )}
                      <Dado rotulo="Observação" valor={ficha.observacao} largo />
                    </dl>
                  </div>
                </>
              ) : (
                <div className="cliente__secao">
                  <h3 className="cliente__secao-titulo">Quem é o cliente?</h3>
                  <div className="cliente__busca">
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                      <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                    <input
                      type="search"
                      aria-label="Buscar cliente"
                      placeholder="Nome ou CPF/CNPJ do cliente…"
                      value={buscaCliente}
                      onChange={(e) => aoDigitarCliente(e.target.value)}
                      autoFocus
                      autoComplete="off"
                    />
                  </div>
                  {carregandoFicha && <p className="texto-discreto">Carregando o cliente…</p>}
                  {achados && (
                    <ul className="nova-cot__achados">
                      {achados.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => void escolherCliente(c.id)}>
                            <strong>{c.nome}</strong>
                            <small className="tabela__mono">{formatarDocumento(c.documento)}</small>
                          </button>
                        </li>
                      ))}
                      {achados.length === 0 && <li className="texto-discreto nova-cot__nenhum">Nenhum cliente encontrado.</li>}
                    </ul>
                  )}
                  <p className="cad-campo__ajuda">
                    Cliente novo?{' '}
                    <button type="button" className="nova-cot__link" onClick={() => setFichaAberta('novo')}>
                      Cadastrar cliente
                    </button>
                  </p>
                </div>
              )}
            </section>

            {/* ─── 2. Endereço e contato (do cadastro) ─── */}
            <section className="cliente__painel" role="tabpanel" id={`${id}-p1`} aria-labelledby={`${id}-t1`} hidden={passo !== 1}>
              {ficha && (
                <>
                  <div className="cliente__secao">
                    <h3 className="cliente__secao-titulo">Endereço</h3>
                    {en ? (
                      <dl className="nova-cot__dados">
                        <Dado rotulo="CEP" valor={en.cep ? en.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') : ''} />
                        <Dado rotulo="Logradouro" valor={`${en.tipo} ${en.logradouro}`} largo />
                        <Dado rotulo="Bairro" valor={en.bairro} />
                        <Dado rotulo="Cidade" valor={`${en.municipio}/${en.uf}`} />
                      </dl>
                    ) : (
                      <p className="alerta alerta--aviso">
                        Cliente sem endereço. Para cotar, informe ao menos o CEP:{' '}
                        <button type="button" className="nova-cot__link" onClick={() => setFichaAberta(ficha.id)}>
                          editar cadastro
                        </button>
                        .
                      </p>
                    )}
                  </div>
                  <div className="cliente__secao">
                    <h3 className="cliente__secao-titulo">Telefones</h3>
                    {ficha.telefones.length ? (
                      <ul className="nova-cot__lista">
                        {ficha.telefones.map((t) => (
                          <li key={t.numero}>
                            <strong>{formatarTelefone(t.numero)}</strong>
                            <small>
                              {t.tipo}
                              {t.whatsapp ? ' · WhatsApp' : ''}
                              {t.principal ? ' · principal' : ''}
                            </small>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="texto-discreto">Nenhum telefone no cadastro.</p>
                    )}
                  </div>
                  <div className="cliente__secao">
                    <h3 className="cliente__secao-titulo">E-mails</h3>
                    {ficha.emails.length ? (
                      <ul className="nova-cot__lista">
                        {ficha.emails.map((m) => (
                          <li key={m.email}>
                            <strong>{m.email}</strong>
                            {m.principal && <small>principal</small>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="texto-discreto">Nenhum e-mail no cadastro.</p>
                    )}
                  </div>
                  <p className="cad-campo__ajuda">
                    Algo errado?{' '}
                    <button type="button" className="nova-cot__link" onClick={() => setFichaAberta(ficha.id)}>
                      Editar cadastro do cliente
                    </button>
                  </p>
                </>
              )}
            </section>

            {/* ─── 3. Ramos a cotar ─── */}
            <section className="cliente__painel" role="tabpanel" id={`${id}-p2`} aria-labelledby={`${id}-t2`} hidden={passo !== 2}>
              <div className="cliente__secao">
                <h3 className="cliente__secao-titulo">Cotação</h3>
                <div className="cliente__grade cliente__grade--12">
                  <div className="cad-campo cliente__c4">
                    <label htmlFor={`${id}-tipo`}>
                      Tipo
                      <span className="cad-campo__obrigatorio" aria-hidden="true">
                        {' '}
                        *
                      </span>
                    </label>
                    <select id={`${id}-tipo`} value={tipoSeguroId} onChange={(e) => setTipoSeguroId(e.target.value)}>
                      <option value="">Selecione…</option>
                      {opcoes?.tiposSeguro.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cad-campo cliente__c8">
                    <label htmlFor={`${id}-obs`}>Observação</label>
                    <input
                      id={`${id}-obs`}
                      value={observacao}
                      onChange={(e) => setObservacao(e.target.value)}
                      maxLength={2000}
                      placeholder="Veículo, bem, perfil…"
                    />
                  </div>
                </div>
              </div>

              <div className="cliente__secao">
                <h3 className="cliente__secao-titulo">Ramos a cotar</h3>
                <div className="cliente__busca">
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  <input
                    type="search"
                    aria-label="Buscar ramo"
                    placeholder="Buscar ramo…"
                    value={buscaRamo}
                    onChange={(e) => setBuscaRamo(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="cliente__ramos nova-cot__ramos">
                  {ramosVisiveis.map((r) => (
                    <label key={r.id} className={`cliente__ramo${ramos[r.id] ? ' cliente__ramo--marcado' : ''}`}>
                      <input type="checkbox" checked={!!ramos[r.id]} onChange={() => alternarRamo(r.id)} />
                      <span>
                        <strong>{r.nome}</strong>
                        {r.descricao && <small>{r.descricao}</small>}
                      </span>
                    </label>
                  ))}
                  {ramosVisiveis.length === 0 && <p className="cliente__vazio">Nenhum ramo encontrado para “{buscaRamo}”.</p>}
                </div>

                {marcados.map((ramoId) => {
                  const ramo = opcoes?.ramos.find((r) => r.id === ramoId);
                  const doRamo = (opcoes?.seguradoras ?? []).filter((s) => s.ramos.includes(ramoId));
                  const lista = doRamo.length ? doRamo : (opcoes?.seguradoras ?? []);
                  return (
                    <fieldset key={ramoId} className="cliente__cotacao">
                      <legend>
                        Seguradoras para <strong>{ramo?.nome}</strong> <small className="texto-discreto">({ramos[ramoId]!.length} marcadas)</small>
                      </legend>
                      {!doRamo.length && (
                        <small className="cad-campo__ajuda">
                          Nenhuma seguradora configurada para este ramo (Configurações › Seguradoras): mostrando todas.
                        </small>
                      )}
                      <div className="cad-multi">
                        {lista.map((s) => (
                          <label key={s.id} className="cad-checkbox">
                            <input type="checkbox" checked={ramos[ramoId]!.includes(s.id)} onChange={() => alternarSeguradora(ramoId, s.id)} />
                            {s.nome}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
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
                Etapa {passo + 1} de {PASSOS.length} · depois de abrir, os valores de cada seguradora e as 3 melhores.
              </span>
              <button type="button" className="botao botao--discreto" onClick={fechar} disabled={salvando}>
                Cancelar
              </button>
              {passo > 0 && (
                <button type="button" className="botao botao--discreto" onClick={() => irPara(passo - 1)} disabled={salvando}>
                  Voltar
                </button>
              )}
              {passo < ultimo ? (
                <button type="button" className="botao botao--primario" onClick={() => irPara(passo + 1)}>
                  Próximo
                </button>
              ) : (
                <button type="button" className="botao botao--primario" onClick={() => void abrir()} disabled={salvando || !opcoes?.podeCotar}>
                  {salvando ? 'Abrindo…' : 'Abrir cotação'}
                </button>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* Cadastro do cliente (novo ou edição): ao salvar, a cotação recarrega a ficha. */}
      <ModalCliente
        aberto={aberto && fichaAberta !== null}
        clienteId={typeof fichaAberta === 'number' ? fichaAberta : null}
        aoFechar={() => setFichaAberta(null)}
        aoSalvar={(c) => void escolherCliente(c.id)}
      />
    </>
  );
}
