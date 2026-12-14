'use client';

/** Janela do cliente, etapa Cotação: tipo de seguro, ramo, grupo/loja/PA, produtor e seguradoras. */
import { formatarData } from '@/lib/formatos';
import { cotacaoVazia } from './cliente-dados';
import type { ContextoModalCliente } from './use-cliente-modal';

export function PainelCotacao({ c }: { c: ContextoModalCliente }): React.JSX.Element {
  const {
    id,
    opcoes,
    dados,
    passo,
    nova,
    setNova,
    existentes,
    setValores,
    buscaRamo,
    setBuscaRamo,
    cotando,
    ramosVisiveis,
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
    rotulo,
  } = c;
  return (
    <section className="cliente__painel" role="tabpanel" id={`${id}-p3`} aria-labelledby={`${id}-t3`} hidden={passo !== 3}>
      {/^credi$/i.test(opcoes?.gruposCliente.find((g) => String(g.id) === dados.grupoClienteId)?.nome ?? '') && (
        <p className="alerta alerta--aviso" role="note">
          Cliente da Credi: a corretora atende, mas não pode vender outros seguros ou serviços para ele. A renovação do que já existe segue pelo quadro &quot;A
          renovar&quot;.
        </p>
      )}
      {existentes.length > 0 && (
        <div className="cliente__existentes">
          <h3 className="cliente__titulo">Cotações do cliente</h3>
          <table className="tabela">
            <thead>
              <tr>
                <th>Nº</th>
                <th>Data</th>
                <th>Ramo</th>
                <th>Tipo</th>
                <th>Status</th>
                <th>Responsável</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {existentes.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td>{formatarData(c.data)}</td>
                  <td>{c.ramo}</td>
                  <td>{c.tipo}</td>
                  <td>{c.status}</td>
                  <td>{c.responsavel}</td>
                  <td>
                    <button type="button" className="botao botao--discreto" onClick={() => setValores({ ids: [c.id], depois: 'voltar' })}>
                      {c.status === 'Em andamento' || c.status === 'Aguardando retorno' ? 'Valores' : 'Ver valores'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="cliente__secao">
        <h3 className="cliente__secao-titulo">Nova cotação</h3>
        {!opcoes?.podeCotar ? (
          <p className="alerta alerta--aviso">Seu perfil não tem permissão para abrir cotações.{cotando ? '' : ' O cliente será salvo sem cotação.'}</p>
        ) : (
          <>
            {/* 1. Tipo de seguro: antes do ramo */}
            <div className="cliente__cot-linha">
              <span className="cliente__cot-rotulo">
                Tipo de seguro <span className="cad-campo__obrigatorio">*</span>
              </span>
              <div className="cliente__filtro" role="radiogroup" aria-label="Tipo de seguro">
                {opcoes.tiposSeguro.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={nova.tipoSeguroId === String(t.id)}
                    className={nova.tipoSeguroId === String(t.id) ? 'cliente__filtro--ativo' : ''}
                    onClick={() => alterarNova({ tipoSeguroId: String(t.id), apoliceRenovadaId: '' })}
                  >
                    {t.nome}
                  </button>
                ))}
              </div>
              {!cotando && (nova.tipoSeguroId || nova.ramoId) && (
                <button type="button" className="cot__link" onClick={() => setNova(cotacaoVazia(opcoes.meuProdutor))}>
                  não abrir cotação
                </button>
              )}
            </div>

            {/* 2. Ramo: um por vez */}
            {!nova.tipoSeguroId ? (
              <p className="cad-campo__ajuda">
                Escolha o tipo de seguro para liberar os ramos.{cotando ? '' : ' Sem cotação, o cliente é salvo só com o cadastro.'}
              </p>
            ) : ramoSel ? (
              <div className="cliente__cot-linha">
                <span className="cliente__cot-rotulo">Ramo</span>
                <strong>{ramoSel.nome}</strong>
                {emAndamento(ramoSel.id) && <small className="cliente__aviso-ramo">já existe cotação em andamento deste ramo</small>}
                <button type="button" className="cot__link" onClick={() => escolherRamo('')}>
                  trocar ramo
                </button>
              </div>
            ) : opcoes.ramos.length === 0 ? (
              <p className="alerta alerta--aviso">Nenhum ramo cadastrado. Cadastre em Configurações › Seguradoras › Ramos.</p>
            ) : (
              <>
                <div className="cliente__ramos-barra">
                  <div className="cliente__busca">
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                      <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                    <input
                      type="search"
                      aria-label="Buscar ramo"
                      placeholder="Buscar o ramo pelo nome ou descrição…"
                      value={buscaRamo}
                      onChange={(e) => setBuscaRamo(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        // Enter não avança a etapa: com um só resultado, escolhe ele.
                        e.preventDefault();
                        if (ramosVisiveis.length === 1) escolherRamo(String(ramosVisiveis[0]!.id));
                      }}
                      autoComplete="off"
                    />
                    {buscaRamo && (
                      <button type="button" className="cliente__busca-limpar" onClick={() => setBuscaRamo('')} aria-label="Limpar busca" title="Limpar busca">
                        ×
                      </button>
                    )}
                  </div>
                </div>
                {ramosVisiveis.length === 0 ? (
                  <p className="cliente__vazio">Nenhum ramo encontrado para “{buscaRamo}”.</p>
                ) : (
                  <div className="cliente__ramos" role="radiogroup" aria-label="Ramo a cotar">
                    {ramosVisiveis.map((r) => (
                      <label key={r.id} className="cliente__ramo">
                        <input type="radio" name={`${id}-ramo`} checked={false} onChange={() => escolherRamo(String(r.id))} />
                        <span>
                          <strong>{r.nome}</strong>
                          {r.descricao && <small>{r.descricao}</small>}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Renovação: referência à apólice anterior (usuário, 25/11/2026) */}
            {nova.tipoSeguroId && ramoSel && renovacao && (
              <div className="cliente__cot-linha">
                <label className="cliente__cot-rotulo" htmlFor={`${id}-cot-anterior`}>
                  Apólice anterior {apolicesRenovaveis.length > 0 && <span className="cad-campo__obrigatorio">*</span>}
                </label>
                {apolicesRenovaveis.length === 0 ? (
                  <small className="cad-campo__ajuda">O cliente não tem apólice de {ramoSel.nome} no sistema: a renovação abre sem a apólice anterior.</small>
                ) : (
                  <select
                    id={`${id}-cot-anterior`}
                    className="cliente__cot-select"
                    value={nova.apoliceRenovadaId}
                    onChange={(e) => alterarNova({ apoliceRenovadaId: e.target.value })}
                  >
                    <option value="">Escolha a apólice que está sendo renovada…</option>
                    {apolicesRenovaveis.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.rotulo.split(' · ')[0]} · {a.seguradora} · vence {formatarData(a.fim)} · {a.status}
                      </option>
                    ))}
                    <option value="fora">Não está no sistema (renovação de outra corretora)</option>
                  </select>
                )}
              </div>
            )}
            {/* 3. Grupo + loja / PA (ramo com veículo), produtor, observação e seguradoras */}
            {ramoSel && (
              <div className="cliente__grade">
                {ramoSel.veiculo && (
                  <div className="cad-campo">
                    {rotulo('cot-grupo', 'Grupo de produção', true)}
                    <select id={`${id}-cot-grupo`} value={nova.grupoId} onChange={(e) => escolherGrupo(e.target.value)}>
                      <option value="">Selecione…</option>
                      {opcoes.gruposProducao.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {grupoSel?.exige && (
                  <div className="cad-campo">
                    {rotulo('cot-local', grupoSel.exige === 'pa' ? 'PA da Credi' : 'Loja', true)}
                    <select id={`${id}-cot-local`} value={nova.localId} onChange={(e) => alterarNova({ localId: e.target.value })}>
                      <option value="">{grupoSel.exige === 'pa' && opcoes.pas.length === 0 ? 'Nenhum PA cadastrado' : 'Selecione…'}</option>
                      {(grupoSel.exige === 'pa' ? opcoes.pas : opcoes.lojas).map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="cad-campo">
                  {rotulo('cot-produtor', produtorDeLoja ? 'Produtor de loja' : 'Produtor', true)}
                  {produtorTravado ? (
                    opcoes.meuProdutor ? (
                      <input
                        id={`${id}-cot-produtor`}
                        value={opcoes.meuProdutorNome ?? ''}
                        readOnly
                        disabled
                        title="O produtor é quem está operando o sistema"
                      />
                    ) : (
                      <small className="cad-campo__ajuda cad-campo__ajuda--erro">
                        Seu usuário não está ligado a um funcionário (Configurações › Funcionários, mesmo e-mail do login).
                      </small>
                    )
                  ) : (
                    <select id={`${id}-cot-produtor`} value={nova.produtor} onChange={(e) => alterarNova({ produtor: e.target.value })}>
                      <option value="">Quem está efetivando…</option>
                      {produtorDeLoja ? (
                        <>
                          {nova.localId && (
                            <optgroup label="Da loja escolhida">
                              {opcoes.produtoresLoja
                                .filter((p) => String(p.lojaId) === nova.localId)
                                .map((p) => (
                                  <option key={p.chave} value={p.chave}>
                                    {p.nome}
                                  </option>
                                ))}
                            </optgroup>
                          )}
                          <optgroup label={nova.localId ? 'Outras lojas' : 'Produtores de loja'}>
                            {opcoes.produtoresLoja
                              .filter((p) => !nova.localId || String(p.lojaId) !== nova.localId)
                              .map((p) => (
                                <option key={p.chave} value={p.chave}>
                                  {p.nome}
                                  {p.loja ? ` · ${p.loja}` : ''}
                                </option>
                              ))}
                          </optgroup>
                        </>
                      ) : (
                        opcoes.funcionarios.map((p) => (
                          <option key={p.chave} value={p.chave}>
                            {p.nome}
                          </option>
                        ))
                      )}
                    </select>
                  )}
                </div>
                <div className={`cad-campo ${!ramoSel.veiculo ? 'cliente__span2' : grupoSel?.exige ? 'cliente__span3' : ''}`}>
                  {rotulo('cot-obs', 'Observação da cotação')}
                  <input id={`${id}-cot-obs`} value={nova.observacao} onChange={(e) => alterarNova({ observacao: e.target.value })} maxLength={2000} />
                </div>
                {semCotacao ? (
                  <p className="alerta alerta--aviso cliente__span3" role="note">
                    <strong>{grupoSel?.nome}</strong> não abre cotação: ao salvar, o cliente é cadastrado e vai para <strong>Pendências de importação</strong>.
                  </p>
                ) : (
                  <fieldset className="cad-campo cliente__span3">
                    <legend>Seguradoras a cotar</legend>
                    {/* Só as seguradoras que operam este ramo (Configurações › Seguradoras › Ramos que opera). */}
                    {!opcoes.seguradoras.some((s) => s.ramos.includes(ramoSel.id)) ? (
                      <small className="cad-campo__ajuda">
                        Nenhuma seguradora habilitada para {ramoSel.nome} (Configurações › Seguradoras › Ramos que opera). A cotação abre assim mesmo e as
                        seguradoras entram depois.
                      </small>
                    ) : (
                      <div className="cad-multi">
                        {opcoes.seguradoras
                          .filter((s) => s.ramos.includes(ramoSel.id))
                          .map((s) => (
                            <label key={s.id} className="cad-checkbox">
                              <input
                                type="checkbox"
                                checked={nova.seguradoras.includes(s.id)}
                                onChange={(e) =>
                                  alterarNova({
                                    seguradoras: e.target.checked ? [...nova.seguradoras, s.id] : nova.seguradoras.filter((x) => x !== s.id),
                                  })
                                }
                              />
                              {s.nome}
                            </label>
                          ))}
                      </div>
                    )}
                  </fieldset>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
