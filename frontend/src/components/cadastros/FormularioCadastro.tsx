'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';

import { Modal } from '@/components/Modal';
import { api, ErroApi, mensagemDeErro } from '@/lib/api-cliente';
import type { Campo, Definicao, Registro } from './tipos';
import { soDigitos } from '@/lib/texto';

type Valores = Record<string, unknown>;
type OpcaoRef = { id: number; rotulo: string };
type EstadoConsulta = { situacao: 'parado' | 'consultando' | 'ok' | 'erro'; mensagem?: string };

interface RespostaIbge {
  codigo: number;
  nome: string;
  uf: string;
  estadoId: number | null;
  jaCadastrado: { id: number; nome: string } | null;
}

interface RespostaCep {
  fonte: 'base' | 'api';
  logradouro: { id: number; tipo: string; nome: string; bairro: string | null } | null;
  sugestao?: { tipo: string; nome: string; bairro: string | null };
  municipio: { id: number; nome: string };
  estado: { sigla: string };
}

function valoresIniciais(def: Definicao, registro: Registro | null): Valores {
  const v: Valores = {};
  for (const c of def.campos) {
    if (registro) v[c.nome] = registro[c.nome] ?? (c.tipo === 'booleano' ? false : c.tipo === 'multisselecao' ? [] : '');
    else v[c.nome] = c.padrao ?? (c.tipo === 'booleano' ? false : c.tipo === 'multisselecao' ? [] : '');
    // Data vem do banco como ISO completo; o <input type="date"> quer só AAAA-MM-DD.
    if (c.tipo === 'data' && v[c.nome]) v[c.nome] = String(v[c.nome]).slice(0, 10);
  }
  return v;
}

/** Aba a mais no formulário do cadastro, com conteúdo próprio (ex.: Permissões). */
export interface AbaExtra {
  rotulo: string;
  conteudo: React.ReactNode;
}

/**
 * Formulário de criar/editar, montado a partir da definição do backend.
 * A validação de verdade é do backend (e do banco); aqui só o básico do
 * navegador para avisar antes de enviar.
 *
 * Consultas automáticas (campo.consulta, só com a consulta por API ligada):
 *  - ibge_municipio: 7 dígitos -> IBGE preenche nome e estado (travados);
 *    o Salvar só libera depois de uma consulta bem-sucedida.
 *  - cep: 8 dígitos -> endereço do sistema ou das APIs preenche tipo, nome,
 *    bairro e município (continuam editáveis).
 */
export function FormularioCadastro({
  definicao,
  registro,
  aberto,
  aoFechar,
  aoSalvar,
  abasExtras,
}: {
  definicao: Definicao;
  /** null = criar */
  registro: Registro | null;
  aberto: boolean;
  aoFechar: () => void;
  aoSalvar: () => void;
  /** Abas a mais, só ao editar (ex.: Permissões no perfil e no funcionário, 07/12/2026). Têm o próprio Salvar. */
  abasExtras?: AbaExtra[];
}): React.JSX.Element {
  const [valores, setValores] = useState<Valores>(() => valoresIniciais(definicao, registro));
  const [opcoesRef, setOpcoesRef] = useState<Record<string, OpcaoRef[]>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [consulta, setConsulta] = useState<EstadoConsulta>({ situacao: 'parado' });
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idBase = useId();
  /** Aba atual, quando a definição tem abas (ex.: seguradora: Cadastro / Ramos). */
  const [aba, setAba] = useState(0);
  const extras = registro ? (abasExtras ?? []) : [];
  // Com abas extras e sem abas na definição, os campos viram a aba "Cadastro".
  const abas = definicao.abas?.length ? definicao.abas : extras.length ? [{ rotulo: 'Cadastro', campos: definicao.campos.map((c) => c.nome) }] : null;
  const emExtra = abas !== null && aba >= abas.length;
  const camposVisiveis = abas ? definicao.campos.filter((c) => abas[Math.min(aba, abas.length - 1)]!.campos.includes(c.nome)) : definicao.campos;

  const campoIbge = definicao.campos.find((c) => c.consulta === 'ibge_municipio');
  // Editando um município que já tem código: liberado até o código mudar.
  const [ibgeConfirmado, setIbgeConfirmado] = useState<string | null>(() =>
    campoIbge && registro?.[campoIbge.nome] ? soDigitos(registro[campoIbge.nome]) : null,
  );
  const salvarBloqueado = !!campoIbge && ibgeConfirmado !== soDigitos(valores[campoIbge.nome]);

  /**
   * Busca as opções dos campos de referência (ex.: Estado no cadastro de Município) e das colunas
   * de referência dos detalhes (chave "campo.coluna", ex.: forma de recebimento da comissão por ramo).
   */
  const buscarOpcoes = useCallback(async (): Promise<Record<string, OpcaoRef[]>> => {
    const refs: [string, string][] = definicao.campos.filter((c) => c.tipo === 'referencia' && c.referencia).map((c) => [c.nome, c.referencia!.recurso]);
    for (const c of definicao.campos) {
      for (const col of c.detalhe?.colunas ?? []) if (col.tipo === 'referencia' && col.referencia) refs.push([`${c.nome}.${col.nome}`, col.referencia.recurso]);
    }
    const pares = await Promise.all(refs.map(async ([chave, recurso]) => [chave, await api<OpcaoRef[]>(`/api/cadastros/${recurso}/opcoes`)] as const));
    return Object.fromEntries(pares);
  }, [definicao]);

  useEffect(() => {
    if (!aberto) return;
    let cancelado = false;
    buscarOpcoes()
      .then((o) => !cancelado && setOpcoesRef(o))
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [aberto, buscarOpcoes]);

  useEffect(
    () => () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    },
    [],
  );

  const definir = (nome: string, valor: unknown) => setValores((v) => ({ ...v, [nome]: valor }));

  async function consultarIbge(codigo: string) {
    setConsulta({ situacao: 'consultando', mensagem: 'Consultando o IBGE…' });
    try {
      const r = await api<RespostaIbge>(`/api/enderecos/ibge/municipio/${codigo}`);
      if (r.jaCadastrado && r.jaCadastrado.id !== registro?.id) {
        setConsulta({ situacao: 'erro', mensagem: `${r.nome} — ${r.uf} já está cadastrado.` });
        return;
      }
      if (!r.estadoId) {
        setConsulta({ situacao: 'erro', mensagem: `${r.nome} é de ${r.uf}, mas o estado ${r.uf} não está cadastrado (Endereços › Estados).` });
        return;
      }
      setValores((v) => ({ ...v, nome: r.nome, estado_id: r.estadoId }));
      setIbgeConfirmado(codigo);
      setConsulta({ situacao: 'ok', mensagem: `${r.nome} — ${r.uf} (IBGE)` });
    } catch (e) {
      setConsulta({ situacao: 'erro', mensagem: mensagemDeErro(e) });
    }
  }

  async function consultarCep(cep: string) {
    setConsulta({ situacao: 'consultando', mensagem: 'Procurando o CEP…' });
    try {
      // registrar=0: aqui é o próprio cadastro de logradouro; só preenche (o município é garantido).
      const r = await api<RespostaCep>(`/api/enderecos/cep/${cep}?registrar=0`);
      const rua = r.logradouro ?? r.sugestao;
      setOpcoesRef(await buscarOpcoes()); // o município pode ter acabado de ser cadastrado
      setValores((v) => ({
        ...v,
        municipio_id: r.municipio.id,
        ...(rua ? { tipo: rua.tipo, nome: rua.nome, bairro: rua.bairro ?? '' } : {}),
      }));
      if (r.fonte === 'base' && r.logradouro && r.logradouro.id !== registro?.id) {
        setConsulta({
          situacao: 'erro',
          mensagem: `Este CEP já está cadastrado: ${r.logradouro.tipo} ${r.logradouro.nome} (${r.municipio.nome} — ${r.estado.sigla}).`,
        });
      } else {
        setConsulta({
          situacao: 'ok',
          mensagem: `${rua ? `${rua.tipo} ${rua.nome}, ` : 'CEP geral do município: '}${r.municipio.nome} — ${r.estado.sigla} (${r.fonte === 'base' ? 'do sistema' : 'da API de CEP'})`,
        });
      }
    } catch (e) {
      setConsulta({ situacao: 'erro', mensagem: e instanceof ErroApi && e.status === 404 ? e.message : mensagemDeErro(e) });
    }
  }

  function aoDigitarConsulta(c: Campo, valor: string) {
    definir(c.nome, valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    const d = soDigitos(valor);
    const tamanho = c.consulta === 'ibge_municipio' ? 7 : 8;

    if (c.consulta === 'ibge_municipio' && d !== ibgeConfirmado) {
      // Código mudou: nome e estado antigos não valem mais.
      setValores((v) => ({ ...v, [c.nome]: valor, nome: '', estado_id: '' }));
    }
    if (d.length !== tamanho) {
      setConsulta({ situacao: 'parado' });
      return;
    }
    temporizador.current = setTimeout(() => void (c.consulta === 'ibge_municipio' ? consultarIbge(d) : consultarCep(d)), 350);
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (salvarBloqueado) return;
    setErro(null);
    setSalvando(true);
    try {
      if (registro) await api(`/api/cadastros/${definicao.chave}/${registro.id}`, { metodo: 'PUT', corpo: valores });
      else await api(`/api/cadastros/${definicao.chave}`, { metodo: 'POST', corpo: valores });
      aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }

  function statusConsulta() {
    if (consulta.situacao === 'parado' || !consulta.mensagem) return null;
    return (
      <small className={`cad-consulta cad-consulta--${consulta.situacao}`} role={consulta.situacao === 'erro' ? 'alert' : 'status'}>
        {consulta.mensagem}
      </small>
    );
  }

  /**
   * detalhe_ligacao (ex.: comissão de cada ramo da seguradora): uma linha por item MARCADO no campo
   * de ligação (aba Ramos), na ordem alfabética. Ramo recém-marcado entra vazio.
   */
  function renderizarDetalhe(c: Campo) {
    const det = c.detalhe!;
    const dono = definicao.campos.find((x) => x.nome === det.campoLigacao);
    const marcados = new Set((Array.isArray(valores[det.campoLigacao]) ? (valores[det.campoLigacao] as (string | number)[]) : []).map(String));
    const itens = [...(dono?.opcoes ?? [])].filter((o) => marcados.has(String(o.valor))).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
    const linhas = (Array.isArray(valores[c.nome]) ? valores[c.nome] : []) as Record<string, unknown>[];
    const linhaDe = (id: number) => linhas.find((l) => Number(l.id) === id);
    const alterar = (id: number, rotulo: string, coluna: string, v: unknown) => {
      const atual = linhaDe(id) ?? { id, rotulo };
      const nova: Record<string, unknown> = { ...atual, rotulo, [coluna]: v };
      // Apagou o valor de uma coluna exigida: desmarca o "fixo" que dependia dela.
      for (const col of det.colunas) if (col.exige === coluna && (v === '' || v === null)) nova[col.nome] = false;
      definir(c.nome, [...linhas.filter((l) => Number(l.id) !== id), nova]);
    };
    const mostrar = (v: unknown) => (typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''));
    const preenchido = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';

    return (
      <fieldset className="cad-campo cad-campo--largo" key={c.nome}>
        <legend>{c.rotulo}</legend>
        {itens.length === 0 ? (
          <p className="cad-campo__ajuda">
            Nenhum ramo habilitado. Habilite os ramos que a seguradora opera na aba {abas?.find((a) => a.campos.includes(det.campoLigacao))?.rotulo ?? 'Ramos'}.
          </p>
        ) : (
          <div className="cad-detalhe">
            <table className="tabela cad-detalhe__tabela">
              <thead>
                <tr>
                  <th>{dono?.rotulo === 'Ramos que opera' ? 'Ramo' : (dono?.rotulo ?? '')}</th>
                  {det.colunas.map((col) => (
                    <th key={col.nome} className={`cad-detalhe__col--${col.tipo}`}>
                      {col.rotulo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {itens.map((o) => {
                  const id = Number(o.valor);
                  const l = linhaDe(id) ?? {};
                  return (
                    <tr key={id}>
                      <td className="cad-detalhe__item">{o.rotulo}</td>
                      {det.colunas.map((col) => {
                        const rotuloCampo = `${col.rotulo} · ${o.rotulo}`;
                        if (col.tipo === 'booleano') {
                          const pode = !col.exige || preenchido(l[col.exige]);
                          return (
                            <td key={col.nome} className="cad-detalhe__col--booleano">
                              <input
                                type="checkbox"
                                aria-label={rotuloCampo}
                                checked={l[col.nome] === true}
                                disabled={!pode}
                                title={pode ? undefined : `Preencha ${det.colunas.find((x) => x.nome === col.exige)?.rotulo ?? ''} para marcar`}
                                onChange={(e) => alterar(id, o.rotulo, col.nome, e.target.checked)}
                              />
                            </td>
                          );
                        }
                        if (col.tipo === 'referencia') {
                          const opcoes = opcoesRef[`${c.nome}.${col.nome}`] ?? [];
                          return (
                            <td key={col.nome}>
                              <select
                                aria-label={rotuloCampo}
                                value={String(l[col.nome] ?? '')}
                                onChange={(e) => alterar(id, o.rotulo, col.nome, e.target.value ? Number(e.target.value) : null)}
                              >
                                <option value="">{opcoes.length ? '— nenhuma —' : 'Nenhuma cadastrada'}</option>
                                {opcoes.map((op) => (
                                  <option key={op.id} value={op.id}>
                                    {op.rotulo}
                                  </option>
                                ))}
                              </select>
                            </td>
                          );
                        }
                        return (
                          <td key={col.nome} className="cad-detalhe__col--percentual">
                            <input
                              aria-label={rotuloCampo}
                              inputMode="decimal"
                              placeholder="—"
                              value={mostrar(l[col.nome])}
                              onChange={(e) => alterar(id, o.rotulo, col.nome, e.target.value)}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {c.ajuda && <small className="cad-campo__ajuda">{c.ajuda}</small>}
      </fieldset>
    );
  }

  function renderizarCampo(c: Campo) {
    const id = `${idBase}-${c.nome}`;
    const valor = valores[c.nome];
    const ajuda = c.ajuda ? <small className="cad-campo__ajuda">{c.ajuda}</small> : null;
    const travado = c.travado === true;
    const rotulo = (
      <label htmlFor={id}>
        {c.rotulo}
        {c.obrigatorio && (
          <span className="cad-campo__obrigatorio" aria-hidden="true">
            {' '}
            *
          </span>
        )}
        {travado && <span className="cad-campo__auto"> · automático</span>}
      </label>
    );

    switch (c.tipo) {
      case 'detalhe_ligacao':
        return renderizarDetalhe(c);
      case 'booleano':
        return (
          <div className="cad-campo cad-campo--checkbox" key={c.nome}>
            <label className="cad-checkbox">
              <input type="checkbox" checked={valor === true} onChange={(e) => definir(c.nome, e.target.checked)} disabled={c.travado === true} />
              {c.rotulo}
              {c.travado === true && <span className="cad-campo__auto"> · automático</span>}
            </label>
            {ajuda}
          </div>
        );
      case 'texto_longo':
        return (
          <div className="cad-campo cad-campo--largo" key={c.nome}>
            {rotulo}
            <textarea
              id={id}
              rows={3}
              maxLength={c.max}
              value={String(valor ?? '')}
              onChange={(e) => definir(c.nome, e.target.value)}
              required={c.obrigatorio}
            />
            {ajuda}
          </div>
        );
      case 'selecao':
        return (
          <div className="cad-campo" key={c.nome}>
            {rotulo}
            <select id={id} value={String(valor ?? '')} onChange={(e) => definir(c.nome, e.target.value)} required={c.obrigatorio} disabled={travado}>
              <option value="">{c.obrigatorio ? 'Selecione…' : '— nenhum —'}</option>
              {c.opcoes?.map((o) => (
                <option key={String(o.valor)} value={String(o.valor)}>
                  {o.rotulo}
                </option>
              ))}
            </select>
            {ajuda}
          </div>
        );
      case 'referencia': {
        const opcoes = opcoesRef[c.nome] ?? [];
        // Se o registro aponta para um item hoje desabilitado, ele continua aparecendo.
        const atual = registro?.[`${c.nome}__rotulo`];
        const faltando = valor && !opcoes.some((o) => o.id === Number(valor)) && atual ? [{ id: Number(valor), rotulo: `${atual} (desabilitado)` }] : [];
        return (
          <div className="cad-campo" key={c.nome}>
            {rotulo}
            <select
              id={id}
              value={String(valor ?? '')}
              onChange={(e) => definir(c.nome, e.target.value)}
              required={c.obrigatorio && !travado}
              disabled={travado}
            >
              <option value="">{travado ? '— preenchido pelo código IBGE —' : c.obrigatorio ? 'Selecione…' : '— nenhum —'}</option>
              {[...faltando, ...opcoes].map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </select>
            {ajuda}
          </div>
        );
      }
      case 'multisselecao': {
        const lista = Array.isArray(valor) ? (valor as (string | number)[]).map(String) : [];
        if (c.ligacao) {
          // Ligação N:N (ex.: ramos da seguradora): lista alfabética, cada item com interruptor.
          const ordenadas = [...(c.opcoes ?? [])].sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
          const alternar = (v: string, ligar: boolean) => definir(c.nome, ligar ? [...lista, v] : lista.filter((x) => x !== v));
          return (
            <fieldset className="cad-campo cad-campo--largo" key={c.nome}>
              <legend>
                {c.rotulo}{' '}
                <span className="cad-campo__auto">
                  · {lista.length} de {ordenadas.length} habilitados
                </span>
              </legend>
              <ul className="cad-toggles">
                {ordenadas.map((o) => {
                  const v = String(o.valor);
                  const ligado = lista.includes(v);
                  const idRot = `${idBase}-${c.nome}-${v}`;
                  return (
                    <li key={v} className={`cad-toggles__item${ligado ? ' cad-toggles__item--ligado' : ''}`}>
                      <span id={idRot}>{o.rotulo}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={ligado}
                        aria-labelledby={idRot}
                        className={`interruptor${ligado ? ' interruptor--ligado' : ''}`}
                        onClick={() => alternar(v, !ligado)}
                      >
                        <span className="interruptor__trilho" aria-hidden="true">
                          <span className="interruptor__bolinha" />
                        </span>
                        <span className="interruptor__rotulo">{ligado ? 'Habilitado' : 'Desabilitado'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {ajuda}
            </fieldset>
          );
        }
        return (
          <fieldset className="cad-campo cad-campo--largo" key={c.nome}>
            <legend>{c.rotulo}</legend>
            <div className="cad-multi">
              {c.opcoes?.map((o) => (
                <label key={String(o.valor)} className="cad-checkbox">
                  <input
                    type="checkbox"
                    checked={lista.includes(String(o.valor))}
                    onChange={(e) => definir(c.nome, e.target.checked ? [...lista, String(o.valor)] : lista.filter((x) => x !== String(o.valor)))}
                  />
                  {o.rotulo}
                </label>
              ))}
            </div>
            {ajuda}
          </fieldset>
        );
      }
      default:
        return (
          <div className={`cad-campo${c.consulta ? ' cad-campo--consulta' : ''}`} key={c.nome}>
            {rotulo}
            <input
              id={id}
              type={c.tipo === 'numero' && !c.consulta ? 'number' : c.tipo === 'url' ? 'url' : c.tipo === 'data' ? 'date' : 'text'}
              inputMode={c.tipo === 'cep' || c.tipo === 'cpf' || c.consulta ? 'numeric' : undefined}
              min={c.minimo}
              max={c.maximo}
              maxLength={c.consulta === 'ibge_municipio' ? 7 : c.tipo === 'cep' ? 9 : c.tipo === 'cnpj' ? 18 : c.tipo === 'cpf' ? 14 : c.max}
              value={valor === null || valor === undefined ? '' : String(valor)}
              onChange={(e) => (c.consulta ? aoDigitarConsulta(c, e.target.value) : definir(c.nome, e.target.value))}
              required={c.obrigatorio && !travado}
              readOnly={travado}
              autoFocus={!!c.consulta}
              autoComplete="off"
            />
            {c.consulta ? statusConsulta() : null}
            {ajuda}
          </div>
        );
    }
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={registro ? `Editar ${definicao.singular}` : `Novo ${definicao.singular}`}
      descricao={registro ? String(registro.nome ?? registro.sigla ?? '') : undefined}
      tamanho={extras.length || definicao.campos.some((c) => c.detalhe) ? 'largo' : 'medio'}
    >
      <div className="cad-form">
        {abas && (
          <div className="cad-abas" role="tablist" aria-label={`Seções de ${definicao.singular}`}>
            {abas.map((a, i) => {
              // Aba de uma multisseleção só (ex.: Ramos): mostra quantos estão marcados.
              const unico = a.campos.length === 1 ? definicao.campos.find((c) => c.nome === a.campos[0] && c.tipo === 'multisselecao') : undefined;
              const qtd = unico && Array.isArray(valores[unico.nome]) ? (valores[unico.nome] as unknown[]).length : null;
              return (
                <button
                  key={a.rotulo}
                  type="button"
                  role="tab"
                  aria-selected={aba === i}
                  className={`cad-aba${aba === i ? ' cad-aba--ativa' : ''}`}
                  onClick={() => setAba(i)}
                >
                  {a.rotulo}
                  {qtd !== null && <span className="cad-aba__qtd">{qtd}</span>}
                </button>
              );
            })}
            {extras.map((x, i) => (
              <button
                key={x.rotulo}
                type="button"
                role="tab"
                aria-selected={aba === abas.length + i}
                className={`cad-aba${aba === abas.length + i ? ' cad-aba--ativa' : ''}`}
                onClick={() => setAba(abas.length + i)}
              >
                {x.rotulo}
              </button>
            ))}
          </div>
        )}
        {/* As abas extras ficam montadas (hidden): trocar de aba não perde o que foi marcado e não salvo. */}
        {extras.map((x, i) => (
          <div key={x.rotulo} role="tabpanel" hidden={aba !== (abas?.length ?? 0) + i}>
            {x.conteudo}
          </div>
        ))}
        <form className="cad-form__corpo" hidden={emExtra} onSubmit={(e) => void enviar(e)}>
          <div className="cad-form__campos" role={abas ? 'tabpanel' : undefined}>
            {camposVisiveis.map(renderizarCampo)}
          </div>

          {erro && (
            <p className="alerta alerta--erro" role="alert" aria-live="assertive">
              {erro}
            </p>
          )}

          <div className="cad-acoes-form">
            {salvarBloqueado && <span className="cad-acoes-form__dica">Informe um código IBGE válido para liberar o Salvar.</span>}
            <button type="button" className="botao botao--discreto" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="botao botao--primario" disabled={salvando || salvarBloqueado}>
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
