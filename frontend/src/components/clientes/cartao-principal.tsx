'use client';

/** Cartão da cotação: produtores (% de cada um), canal de venda e observação. */
import { formatarMoedaCentavos } from '@/lib/formatos';
import { pct, lerValor, valido, variacao } from './valores-cotacao-dados';
import type { Cotacao } from './valores-cotacao-dados';
import type { ContextoValoresCotacao } from './use-valores-cotacao';
import type { CalculoCartao } from './cartao-cotacao';

export function PrincipalCotacao({ c, v, k }: { c: Cotacao; v: ContextoValoresCotacao; k: CalculoCartao }): React.JSX.Element {
  const { obs, setObs, canais, setCanais, limparAvisos, alterarProdutor, incluirProdutor, removerProdutor } = v;
  const { ps, top, travada, atualTotal, base, comissaoBase, somaProd, usados, corretora, lojas } = k;
  return (
    <div className="cot__principal">
      <div className="cot__faixas">
        {(() => {
          // Canal de venda e o local que ele pede (loja / PA da Credi): a apólice herda da cotação.
          const k = canais[c.id] ?? { canalId: '', localId: '' };
          const canal = c.opcoesCanais.find((o) => String(o.id) === k.canalId);
          return (
            <div className="cot__faixa cot__faixa--canal" role="group" aria-label="Canal de venda">
              <span className="cot__faixa-titulo">Canal</span>
              <select
                aria-label="Canal de venda"
                className="cot__canal"
                value={k.canalId}
                disabled={travada}
                onChange={(e) => {
                  limparAvisos();
                  setCanais((m) => ({ ...m, [c.id]: { canalId: e.target.value, localId: '' } }));
                }}
              >
                <option value="">Escolha…</option>
                {c.opcoesCanais.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome}
                  </option>
                ))}
              </select>
              {canal?.exige && (
                <select
                  aria-label={canal.exige === 'pa' ? 'PA da Credi' : 'Loja'}
                  className="cot__canal"
                  value={k.localId}
                  disabled={travada}
                  onChange={(e) => {
                    limparAvisos();
                    setCanais((m) => ({ ...m, [c.id]: { ...k, localId: e.target.value } }));
                  }}
                >
                  <option value="">{canal.exige === 'pa' ? (canal.locais.length ? 'PA da Credi…' : 'Nenhum PA cadastrado') : 'Loja…'}</option>
                  {canal.locais.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nome}
                    </option>
                  ))}
                </select>
              )}
            </div>
          );
        })()}
        <div className="cot__faixa" role="group" aria-label="Produtores">
          <span
            className="cot__faixa-titulo"
            title={c.podeEscolherProdutor ? undefined : 'O produtor é quem está operando o sistema (só perfis como Administrador, Gestão, Supervisor trocam)'}
          >
            Produtores
            {ps.length > 0 && <span className={`cot__soma${somaProd !== 100 ? ' cot__soma--erro' : ''}`}>{pct.format(somaProd)}%</span>}
          </span>
          {ps.length === 0 && <span className="cot__vazio">Nenhum. Inclua quem divide a comissão.</span>}
          <ul className="cot__produtores">
            {ps.map((p, i) => {
              const perc = lerValor(p.percentual);
              const parte = comissaoBase !== null && valido(perc) ? (comissaoBase * perc) / 100 : null;
              return (
                <li key={i}>
                  <select
                    aria-label={`Produtor ${i + 1}`}
                    value={p.chave}
                    disabled={travada || !c.podeEscolherProdutor}
                    onChange={(e) =>
                      alterarProdutor(c.id, i, {
                        chave: e.target.value,
                      })
                    }
                  >
                    <option value="">Escolha…</option>
                    {[
                      ['Corretora', corretora],
                      ['Lojas', lojas],
                    ].map(([rotulo, opcoes]) =>
                      (opcoes as typeof corretora).length ? (
                        <optgroup key={rotulo as string} label={rotulo as string}>
                          {(opcoes as typeof corretora).map((o) => (
                            <option key={o.chave} value={o.chave} disabled={usados.has(o.chave) && o.chave !== p.chave}>
                              {o.nome}
                            </option>
                          ))}
                        </optgroup>
                      ) : null,
                    )}
                  </select>
                  <span className="cot__perc">
                    <input
                      aria-label={`% do produtor ${i + 1}`}
                      inputMode="decimal"
                      value={p.percentual}
                      disabled={travada || !c.podeEscolherProdutor}
                      onChange={(e) =>
                        alterarProdutor(c.id, i, {
                          percentual: e.target.value,
                        })
                      }
                    />
                    %
                  </span>
                  {parte !== null && <small className="cot__parte">{formatarMoedaCentavos(parte)}</small>}
                  {!travada && c.podeEscolherProdutor && (
                    <button type="button" className="cot__remover" aria-label={`Remover produtor ${i + 1}`} onClick={() => removerProdutor(c.id, i)}>
                      ×
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {!travada && c.podeEscolherProdutor && (
            <button type="button" className="cot__link" onClick={() => incluirProdutor(c.id)}>
              + Produtor
            </button>
          )}
          {base && ps.length > 0 && (
            <span className="cot__base">
              {comissaoBase !== null ? (
                <>
                  Comissão {base.nome}: <strong>{formatarMoedaCentavos(comissaoBase)}</strong>
                </>
              ) : (
                <>Divisão: informe comissão % e prêmio líquido de {base.nome}.</>
              )}
            </span>
          )}
        </div>
      </div>
      <div className="cot__classif">
        <div className="cot__bloco">
          <h4 className="cot__bloco-titulo">Classificação</h4>
          <ol className="cot__melhores" aria-label="3 melhores">
            {[0, 1, 2].map((i) => {
              const t = top[i];
              const v = t ? variacao(t.valor, atualTotal) : null;
              return (
                <li key={i} className={`cot__melhor${t ? '' : ' cot__melhor--vazio'}${i === 0 && t ? ' cot__melhor--primeiro' : ''}`}>
                  <span className="cot__pos">{i + 1}º</span>
                  {t ? (
                    <>
                      <strong className="cot__melhor-nome">{t.nome}</strong>
                      <span className="cot__preco">{formatarMoedaCentavos(t.valor)}</span>
                      {v ? (
                        <small className={`cot__var cot__var--${v.classe}`}>{v.texto}</small>
                      ) : (
                        <small className="cot__var">{i > 0 && top[0] ? `+${formatarMoedaCentavos(t.valor - top[0].valor)} que o 1º` : ''}</small>
                      )}
                    </>
                  ) : (
                    <span className="texto-discreto cot__melhor-nome">aguardando valor</span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="cot__bloco">
          <label className="cot__bloco-titulo" htmlFor={`obs-cot-${c.id}`}>
            Observações
          </label>
          <textarea
            id={`obs-cot-${c.id}`}
            className="cot__obs"
            value={obs[c.id] ?? ''}
            maxLength={2000}
            disabled={travada}
            placeholder="O que o cliente pediu, retorno combinado, condições…"
            onChange={(e) => {
              limparAvisos();
              setObs((o) => ({ ...o, [c.id]: e.target.value }));
            }}
          />
        </div>
      </div>
    </div>
  );
}
