'use client';

/**
 * Ficha do cliente (usuário, 25/11/2026):
 *  - DetalheApolice: "em seguros deve poder clicar na apólice e assim exibir os dados, configurações de
 *    comissão, parcelamento e demais dados". Fica DENTRO da ficha (sem modal sobre modal); o menu lateral
 *    lista as apólices do cliente para trocar de uma para outra. Refeito no mesmo dia depois do print
 *    ("ficou estranho"): faixa com os números da comissão no topo, só os dados preenchidos (sem a
 *    repetição de "não informado") e as parcelas pagas embaixo.
 *  - SecaoPendentes: Financeiro › Pendentes ("na aba de financeiro deve ter as comissões e pendentes").
 *
 * De onde vem cada dado:
 *  - Comissão PREVISTA = apolice.comissao (prêmio líquido × % do extrato da seguradora; o Quiver foi
 *    zerado em 24/11/2026). RECEBIDA = soma das parcelas do extrato casadas com a apólice.
 *  - Parcelamento: a apólice não guarda; vem da 1ª parcela do Quiver (pendência do 1º pagamento, só
 *    apólices novas desde 16/11/2026) ou da cotação do sistema que virou a apólice.
 */

import { classeApolice, percentual, rotuloParcela, type Ficha, type ParcelaPaga } from '@/components/clientes/FichaCliente';
import { formatarData, formatarMoeda } from '@/lib/formatos';
import { Dado } from '@/components/Dado';

type Apolice = Ficha['apolices'][number];

const moeda = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatarMoeda(v));
const ORIGENS: Record<string, string> = { quiver: 'Quiver', quiver_relatorio: 'Quiver', teleport: 'Teleport', sistema: 'Cadastrada no sistema', extrato: 'Extrato da seguradora' };

/** % da comissão: o do extrato ("extrato da seguradora (32%)"), o da cotação ou comissão ÷ prêmio. */
export function percentualComissao(a: Apolice): number | null {
  const m = a.comissaoOrigem?.match(/\(([\d.,]+)%\)/);
  if (m) return Number(m[1]!.replace(',', '.'));
  if (a.cotacao?.comissaoPercentual != null) return a.cotacao.comissaoPercentual;
  if (a.comissao !== null && a.premioLiquido) return Math.round((a.comissao / a.premioLiquido) * 10000) / 100;
  return null;
}

/** Recebido (extrato) e a receber da apólice. */
export function saldoComissao(a: Apolice, parcelas: ParcelaPaga[] | null) {
  const pagas = (parcelas ?? []).filter((p) => p.apoliceId === a.id);
  const recebida = pagas.reduce((s, p) => s + p.comissao, 0);
  const aReceber = a.comissao === null ? null : Math.max(0, Math.round((a.comissao - recebida) * 100) / 100);
  return { pagas, recebida, aReceber };
}

/** Par rótulo/valor; some quando não há valor (nada de "não informado" repetido). */

function Numero({ rotulo, valor, destaque = false, nota }: { rotulo: string; valor: React.ReactNode; destaque?: boolean; nota?: string }) {
  return (
    <div className={`apolice-det__numero${destaque ? ' apolice-det__numero--destaque' : ''}`}>
      <span className="apolice-det__numero-rotulo">{rotulo}</span>
      <strong>{valor}</strong>
      {nota && <small>{nota}</small>}
    </div>
  );
}

export function DetalheApolice({ apolice: a, parcelas }: { apolice: Apolice; parcelas: ParcelaPaga[] | null }): React.JSX.Element {
  const pct = percentualComissao(a);
  const { pagas, recebida, aReceber } = saldoComissao(a, parcelas);
  const pp = a.primeiraParcela;
  const qtdParcelas = pp?.parcelas ?? a.cotacao?.parcelas ?? null;
  const temParcelamento = qtdParcelas !== null || !!pp?.forma || !!pp?.vencimento;

  return (
    <div className="cliente__secao apolice-det">
      <div className="apolice-det__topo">
        <h3 className="apolice-det__titulo">
          <span className="doc">{a.numero ?? 'sem número'}</span>
          <span className={`etiqueta ${classeApolice(a.efeito, a.status)}`}>{a.status}</span>
        </h3>
        <span className="texto-discreto apolice-det__sub">
          {a.seguradora} · {a.ramo} · {a.tipo}
          {a.zeroKm === true ? ' · 0 km' : ''} · {formatarData(a.inicio)} até {formatarData(a.fim)}
        </span>
      </div>

      {/* Comissão em números, a primeira coisa que se procura */}
      <div className="apolice-det__numeros">
        <Numero rotulo="Prêmio líquido" valor={moeda(a.premioLiquido)} nota={a.premioTotal !== null ? `total ${moeda(a.premioTotal)}` : undefined} />
        <Numero
          rotulo="% comissão"
          valor={pct === null ? '—' : percentual(pct)}
          nota={pct === null ? 'ainda sem extrato' : a.cotacao?.comissaoPercentual != null && !a.comissaoOrigem ? 'da cotação' : 'do extrato'}
        />
        <Numero rotulo="Comissão prevista" valor={moeda(a.comissao)} />
        <Numero rotulo="Recebida" valor={moeda(recebida)} nota={`${pagas.length} parcela${pagas.length === 1 ? '' : 's'}`} />
        <Numero rotulo="A receber" valor={aReceber === null ? '—' : moeda(aReceber)} destaque={!!aReceber} />
      </div>

      <div className="apolice-det__colunas">
        <dl className="apolice-det__lista">
          <Dado classe="apolice-det__dado" rotulo="Emitida em" valor={a.emitida ? formatarData(a.emitida) : null} />
          <Dado
            classe="apolice-det__dado"
            rotulo="Renovação de"
            valor={a.renovaDe ? `${a.renovaDe.numero ?? 'sem número'} (${a.renovaDe.seguradora})` : null}
          />
          <Dado classe="apolice-det__dado" rotulo="Grupo" valor={[a.grupo, a.canal !== a.grupo ? a.canal : null, a.local].filter(Boolean).join(' · ')} />
          <Dado classe="apolice-det__dado" rotulo="Produtor" valor={a.fechamento} />
          <Dado
            rotulo="Origem"
            valor={`${ORIGENS[a.origem] ?? a.origem}${a.idOrigem ? ` · doc. ${a.idOrigem}` : ''}${a.viaTeleport ? ' · via Teleport' : ''}`}
          />
          <Dado
            classe="apolice-det__dado"
            rotulo="Cadastrada"
            valor={`${formatarData(a.cadastradaEm.slice(0, 10))}${a.cadastradaPor ? ` · ${a.cadastradaPor}` : ''}`}
          />
        </dl>
        <dl className="apolice-det__lista">
          {temParcelamento ? (
            <>
              <Dado classe="apolice-det__dado" rotulo="Parcelamento" valor={qtdParcelas === null ? null : qtdParcelas === 1 ? 'à vista' : `${qtdParcelas}x`} />
              <Dado classe="apolice-det__dado" rotulo="Forma de pagto" valor={pp?.forma} />
              <Dado classe="apolice-det__dado" rotulo="1ª parcela vence" valor={pp?.vencimento ? formatarData(pp.vencimento) : null} />
              <Dado
                rotulo="1º pagamento"
                valor={
                  pp ? (
                    <span
                      className={`etiqueta ${pp.status === 'paga' ? 'etiqueta--ok' : pp.status === 'cancelada' ? 'etiqueta--tranquilo' : 'etiqueta--atencao'}`}
                    >
                      {pp.status}
                    </span>
                  ) : null
                }
              />
            </>
          ) : (
            <Dado classe="apolice-det__dado" rotulo="Parcelamento" valor={<span className="texto-discreto">não veio do Quiver para esta apólice</span>} />
          )}
          {a.cotacao && (
            <>
              <Dado
                classe="apolice-det__dado"
                rotulo="Co-corretor"
                valor={a.cotacao.cocorretorPercentual === null ? null : percentual(a.cotacao.cocorretorPercentual)}
              />
              <Dado
                classe="apolice-det__dado"
                rotulo="Agenciamento"
                valor={a.cotacao.agenciamentoPercentual === null ? null : percentual(a.cotacao.agenciamentoPercentual)}
              />
              <Dado classe="apolice-det__dado" rotulo="Recebimento" valor={a.cotacao.formaRecebimento} />
              <Dado classe="apolice-det__dado" rotulo="Franquia" valor={a.cotacao.franquia === null ? null : moeda(a.cotacao.franquia)} />
              <Dado
                classe="apolice-det__dado"
                rotulo="Imp. segurada"
                valor={a.cotacao.importanciaSegurada === null ? null : moeda(a.cotacao.importanciaSegurada)}
              />
            </>
          )}
        </dl>
      </div>

      <h4 className="apolice-det__subtitulo">Parcelas pagas · extrato da seguradora</h4>
      {parcelas === null ? (
        <p className="texto-discreto">Carregando…</p>
      ) : pagas.length === 0 ? (
        <p className="texto-discreto">Nenhuma parcela paga nos extratos importados.</p>
      ) : (
        <div className="tabela-rolante ficha__tabela">
          <table className="tabela">
            <thead>
              <tr>
                <th>Parcela</th>
                <th>Paga em</th>
                <th className="tabela__num">Prêmio líq.</th>
                <th className="tabela__num">%</th>
                <th className="tabela__num">Comissão</th>
                <th className="tabela__num">Líquida</th>
              </tr>
            </thead>
            <tbody>
              {pagas.map((p) => (
                <tr key={p.id}>
                  <td>{rotuloParcela(p)}</td>
                  <td>{formatarData(p.pagaEm)}</td>
                  <td className="tabela__num">{moeda(p.premio)}</td>
                  <td className="tabela__num">{percentual(p.percentual)}</td>
                  <td className={`tabela__num${p.comissao < 0 ? ' ficha__estorno' : ''}`}>{moeda(p.comissao)}</td>
                  <td className="tabela__num">{moeda(p.comissaoLiquida)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─────────── Financeiro › Pendentes ───────────

/** Apólices ativas/pendentes com comissão a receber (ou sem % ainda) e 1º pagamento em aberto. */
export function pendentesDoCliente(ficha: Ficha | null, parcelas: ParcelaPaga[] | null) {
  const ativas = (ficha?.apolices ?? []).filter((a) => a.efeito !== 'encerrada');
  const comissao = ativas.map((a) => ({ a, ...saldoComissao(a, parcelas) })).filter((x) => x.aReceber === null || x.aReceber > 0);
  const primeiroPagamento = (ficha?.apolices ?? []).filter((a) => a.primeiraParcela?.status === 'pendente');
  return { comissao, primeiroPagamento };
}

export function SecaoPendentes({
  ficha,
  parcelas,
  aoAbrir,
}: {
  ficha: Ficha | null;
  parcelas: ParcelaPaga[] | null;
  aoAbrir: (apoliceId: number) => void;
}): React.JSX.Element {
  if (!ficha || parcelas === null) return <p className="texto-discreto">Carregando…</p>;
  const { comissao, primeiroPagamento } = pendentesDoCliente(ficha, parcelas);
  const total = comissao.reduce((s, x) => s + (x.aReceber ?? 0), 0);
  return (
    <>
      <div className="cliente__secao">
        <div className="cliente__secao-cabeca">
          <h3 className="cliente__secao-titulo">
            Comissão a receber {comissao.length > 0 && <span className="texto-discreto ficha__resumo">{formatarMoeda(total)} nos seguros ativos</span>}
          </h3>
        </div>
        {comissao.length === 0 ? (
          <p className="texto-discreto">Nada a receber nos seguros ativos.</p>
        ) : (
          <div className="tabela-rolante ficha__tabela">
            <table className="tabela ficha__seguros">
              <thead>
                <tr>
                  <th>Apólice</th>
                  <th>Vigência</th>
                  <th className="tabela__num">Prevista</th>
                  <th className="tabela__num">Recebida</th>
                  <th className="tabela__num">A receber</th>
                </tr>
              </thead>
              <tbody>
                {comissao.map(({ a, recebida, aReceber }) => (
                  <tr
                    key={a.id}
                    className="ficha__linha-clicavel"
                    tabIndex={0}
                    title="Abrir a apólice"
                    onClick={() => aoAbrir(a.id)}
                    onKeyDown={(e) => e.key === 'Enter' && aoAbrir(a.id)}
                  >
                    <td>
                      <span className="doc">{a.numero ?? 'sem número'}</span>
                      <small className="ficha__sub">
                        {a.seguradora} · {a.ramo}
                      </small>
                    </td>
                    <td className="ficha__nowrap">
                      {formatarData(a.inicio)}
                      <small className="ficha__sub">até {formatarData(a.fim)}</small>
                    </td>
                    <td className="tabela__num">
                      {a.comissao === null ? <span className="texto-discreto">sem %</span> : moeda(a.comissao)}
                      {percentualComissao(a) !== null && <small className="ficha__sub">{percentual(percentualComissao(a))}</small>}
                    </td>
                    <td className="tabela__num">{moeda(recebida)}</td>
                    <td className="tabela__num">{aReceber === null ? <span className="texto-discreto">—</span> : <strong>{moeda(aReceber)}</strong>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {comissao.some((x) => x.aReceber === null) && (
          <p className="apolice-det__nota">
            &quot;sem %&quot;: a apólice ainda não apareceu em nenhum extrato de comissão importado, então não há % nem comissão prevista.
          </p>
        )}
      </div>

      <div className="cliente__secao">
        <div className="cliente__secao-cabeca">
          <h3 className="cliente__secao-titulo">1º pagamento pendente</h3>
        </div>
        {primeiroPagamento.length === 0 ? (
          <p className="texto-discreto">Nenhum 1º pagamento em aberto.</p>
        ) : (
          <div className="tabela-rolante ficha__tabela">
            <table className="tabela ficha__seguros">
              <thead>
                <tr>
                  <th>Apólice</th>
                  <th>Vencimento</th>
                  <th>Forma de pagto</th>
                  <th>Parcelas</th>
                </tr>
              </thead>
              <tbody>
                {primeiroPagamento.map((a) => (
                  <tr
                    key={a.id}
                    className="ficha__linha-clicavel"
                    tabIndex={0}
                    onClick={() => aoAbrir(a.id)}
                    onKeyDown={(e) => e.key === 'Enter' && aoAbrir(a.id)}
                  >
                    <td>
                      <span className="doc">{a.numero ?? 'sem número'}</span>
                      <small className="ficha__sub">
                        {a.seguradora} · {a.ramo}
                      </small>
                    </td>
                    <td>{formatarData(a.primeiraParcela!.vencimento)}</td>
                    <td>{a.primeiraParcela!.forma ?? '—'}</td>
                    <td>{a.primeiraParcela!.parcelas ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
