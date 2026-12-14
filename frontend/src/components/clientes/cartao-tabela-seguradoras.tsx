'use client';

/** Cartão da cotação: tabela das seguradoras (situação, prêmios, comissão, parcelas, ranking, cálculo pela API, detalhes). */
import { Fragment } from 'react';
import { formatarMoedaCentavos } from '@/lib/formatos';
import { type Status, decimal, pct, lerValor, comissaoCorretora, comissaoReais } from './valores-cotacao-dados';
import type { Cotacao } from './valores-cotacao-dados';
import type { ContextoValoresCotacao } from './use-valores-cotacao';
import type { CalculoCartao } from './cartao-cotacao';

export function TabelaSeguradoras({ c, v, k }: { c: Cotacao; v: ContextoValoresCotacao; k: CalculoCartao }): React.JSX.Element {
  const { setFoco, detalhes, setDetalhes, alterar, formatar, usarOferta } = v;
  const { ls, posicao, travada, rotuloExtra, base } = k;
  return (
    <div className="cot__tabela-rolante">
      <table className="tabela cot__tabela">
        <thead>
          <tr>
            <th>Seguradora</th>
            <th className="cot__col-pct" title="Comissão escolhida no cálculo da seguradora">
              Comis. %
            </th>
            <th className="cot__col-valor">Prêmio líq.</th>
            <th className="cot__col-valor">Prêmio total</th>
            <th className="cot__col-parc" title="Parcelas do prêmio (1 = à vista)">
              Parc.
            </th>
            <th className="cot__col-valor">{rotuloExtra}</th>
            <th className="cot__col-calc" title="Comissão da corretora: prêmio líquido × (comissão − co-corretor) %">
              Comissão
            </th>
            <th className="cot__col-sit">Situação</th>
            <th className="cot__col-obs">Observação</th>
            <th className="cot__col-mais">
              <span className="visualmente-oculto">Detalhes da comissão</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {ls.length === 0 && (
            <tr>
              <td colSpan={10} className="cad-vazio">
                Nenhuma seguradora nesta cotação. Inclua abaixo.
              </td>
            </tr>
          )}
          {ls.map((l) => {
            const p = posicao.get(l.seguradoraId);
            const cr = comissaoReais(l);
            const classes = [
              p ? `valores__linha--top valores__linha--${p}` : '',
              l.status === 'Recusada' ? 'valores__linha--recusada' : '',
              base?.seguradoraId === l.seguradoraId ? 'cot__linha--base' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const campo = (k: 'comissao' | 'premioLiquido' | 'premio' | 'extra' | 'cocorretor' | 'agenciamento', rotulo: string, ph: string) => (
              <input
                className="cot__num"
                aria-label={`${rotulo} ${l.nome}`}
                inputMode="decimal"
                placeholder={ph}
                value={l[k]}
                disabled={travada}
                onChange={(e) =>
                  alterar(c.id, l.seguradoraId, {
                    [k]: e.target.value,
                  })
                }
                onBlur={() => formatar(c.id, l, k)}
              />
            );
            const chaveDet = `${c.id}-${l.seguradoraId}`;
            const aberto = detalhes[chaveDet] === true;
            const pctCorretora = comissaoCorretora(l);
            // Resumo no botão: o que já foi preenchido no detalhe.
            const temDetalhe = !!(l.formaRecebimentoId || lerValor(l.cocorretor) || l.agenciamento.trim());
            // Integração com a API da seguradora (24/11/2026)
            const apiSeg = c.seguradoras.find((s) => s.seguradoraId === l.seguradoraId)?.api ?? null;
            const ultimo = apiSeg?.ultimo ?? null;
            const ofertas = ultimo?.ofertas ?? [];
            const tituloApi = apiSeg
              ? [
                  apiSeg.pronta ? 'Integrada: calcula pela API da seguradora.' : `Integração ainda não pronta: ${apiSeg.motivo ?? ''}`,
                  ultimo
                    ? `Último cálculo (${new Date(ultimo.dataHora).toLocaleString('pt-BR')}): ${ultimo.situacao}${ultimo.mensagem ? ` — ${ultimo.mensagem}` : ''}`
                    : '',
                ]
                  .filter(Boolean)
                  .join('\n')
              : '';
            return (
              <Fragment key={l.seguradoraId}>
                <tr
                  className={classes || undefined}
                  onFocus={() =>
                    setFoco((f) => ({
                      ...f,
                      [c.id]: l.seguradoraId,
                    }))
                  }
                >
                  <td className="cot__seg">
                    {p && <span className="valores__selo">{p}º</span>}
                    {l.nome}
                    {l.atual && <span className="cot__atual">atual</span>}
                    {apiSeg && (
                      <span
                        className={`cot__api cot__api--${apiSeg.pronta ? (ultimo?.situacao ?? 'pronta') : 'pendente'}`}
                        title={tituloApi}
                        aria-label={tituloApi}
                      >
                        API
                      </span>
                    )}
                  </td>
                  <td>{campo('comissao', 'Comissão %', '%')}</td>
                  <td>{campo('premioLiquido', 'Prêmio líquido', '0,00')}</td>
                  <td>{campo('premio', 'Prêmio total', '0,00')}</td>
                  <td>
                    <input
                      className="cot__num cot__parc"
                      aria-label={`Parcelas ${l.nome}`}
                      inputMode="numeric"
                      placeholder="nº"
                      title="Parcelas do prêmio (1 = à vista)"
                      maxLength={2}
                      value={l.parcelas}
                      disabled={travada}
                      onChange={(e) => alterar(c.id, l.seguradoraId, { parcelas: e.target.value.replace(/\D/g, '') })}
                    />
                  </td>
                  <td>{campo('extra', rotuloExtra, '0,00')}</td>
                  <td className={`tabela__num${cr !== null ? ' cot__calc' : ' texto-discreto'}`}>{cr !== null ? decimal.format(cr) : '—'}</td>
                  <td>
                    <select
                      aria-label={`Situação ${l.nome}`}
                      value={l.status}
                      disabled={travada}
                      onChange={(e) =>
                        alterar(c.id, l.seguradoraId, {
                          status: e.target.value as Status,
                        })
                      }
                    >
                      <option value="Pendente">Pendente</option>
                      <option value="Cotada">Cotada</option>
                      <option value="Recusada">Recusada</option>
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`Observação ${l.nome}`}
                      value={l.observacao}
                      maxLength={2000}
                      disabled={travada}
                      placeholder="Coberturas, parcelas…"
                      title={l.observacao || undefined}
                      onChange={(e) =>
                        alterar(c.id, l.seguradoraId, {
                          observacao: e.target.value,
                        })
                      }
                    />
                  </td>
                  <td className="cot__col-mais">
                    <button
                      type="button"
                      className={`cot__mais${aberto ? ' cot__mais--aberto' : ''}${temDetalhe || ofertas.length ? ' cot__mais--preenchido' : ''}`}
                      aria-expanded={aberto}
                      aria-controls={`det-${chaveDet}`}
                      aria-label={`Detalhes da comissão ${l.nome}`}
                      title={
                        ofertas.length
                          ? 'Forma de recebimento, co-corretor, agenciamento e as ofertas da API'
                          : 'Forma de recebimento, co-corretor e agenciamento'
                      }
                      onClick={() => setDetalhes((d) => ({ ...d, [chaveDet]: !aberto }))}
                    >
                      <span aria-hidden="true">{aberto ? '▴' : '▾'}</span>
                    </button>
                  </td>
                </tr>
                {aberto && (
                  <tr id={`det-${chaveDet}`} className="cot__detalhe">
                    <td colSpan={10}>
                      <div className="cot__detalhe-campos" role="group" aria-label={`Comissão ${l.nome}`}>
                        <label>
                          <span>Forma de recebimento</span>
                          <select
                            value={l.formaRecebimentoId}
                            disabled={travada}
                            onChange={(e) => alterar(c.id, l.seguradoraId, { formaRecebimentoId: e.target.value })}
                          >
                            <option value="">{c.formasRecebimento.length ? '— escolha —' : 'Nenhuma cadastrada (Configurações › Seguradoras)'}</option>
                            {c.formasRecebimento.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.nome}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>% co-corretor</span>
                          {campo('cocorretor', '% co-corretor', '0')}
                        </label>
                        <p className="cot__detalhe-calc">
                          <span>% corretora</span>
                          <strong>{pctCorretora !== null ? `${pct.format(pctCorretora)}%` : '—'}</strong>
                        </p>
                        <label>
                          <span>Agenciamento %</span>
                          {campo('agenciamento', 'Agenciamento %', '—')}
                        </label>
                      </div>
                      {ofertas.length > 0 && (
                        <div className="cot__ofertas" role="group" aria-label={`Ofertas da API ${l.nome}`}>
                          <span className="cot__ofertas-titulo">
                            Ofertas da {l.nome}
                            {ultimo?.protocolo ? ` · nº ${ultimo.protocolo}` : ''}
                          </span>
                          {ofertas.map((o) => (
                            <span key={o.codigo} className={`cot__oferta${o.codigo === ultimo?.escolhida ? ' cot__oferta--escolhida' : ''}`}>
                              <span className="cot__oferta-nome" title={o.nome}>
                                {o.nome}
                              </span>
                              <strong>{o.premioTotal !== null ? formatarMoedaCentavos(o.premioTotal) : '—'}</strong>
                              {o.franquia !== null && <small>franquia {formatarMoedaCentavos(o.franquia)}</small>}
                              {!travada && o.premioTotal !== null && (
                                <button type="button" className="botao botao--discreto cot__oferta-usar" onClick={() => usarOferta(c, l.seguradoraId, o)}>
                                  Usar
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
