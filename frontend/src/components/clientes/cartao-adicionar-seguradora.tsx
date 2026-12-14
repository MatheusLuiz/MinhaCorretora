'use client';

/** Cartão da cotação: incluir seguradora (as que operam o ramo e ainda não estão na cotação). */
import type { Cotacao } from './valores-cotacao-dados';
import type { ContextoValoresCotacao } from './use-valores-cotacao';
import type { CalculoCartao } from './cartao-cotacao';

export function AdicionarSeguradora({ c, v, k }: { c: Cotacao; v: ContextoValoresCotacao; k: CalculoCartao }): React.JSX.Element {
  const { adicionar, setAdicionar, salvando, calculando, incluirSeguradora, calcular } = v;
  const { ls } = k;
  return (
    <div className="valores__adicionar">
      {(() => {
        const restantes = c.disponiveis.filter((d) => !ls.some((l) => l.seguradoraId === d.id));
        return restantes.length ? (
          <>
            <select
              aria-label="Incluir seguradora"
              value={adicionar[c.id] ?? ''}
              onChange={(e) =>
                setAdicionar((a) => ({
                  ...a,
                  [c.id]: e.target.value,
                }))
              }
            >
              <option value="">Incluir seguradora…</option>
              {restantes.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
            <button type="button" className="botao botao--discreto" disabled={!adicionar[c.id]} onClick={() => incluirSeguradora(c)}>
              + Incluir
            </button>
          </>
        ) : (
          <small className="texto-discreto">Todas as seguradoras do ramo já estão na cotação.</small>
        );
      })()}
      {(() => {
        const prontas = c.seguradoras.filter((s) => s.api?.pronta && ls.some((l) => l.seguradoraId === s.seguradoraId));
        const integradas = c.seguradoras.filter((s) => s.api).length;
        if (!integradas) return null;
        return (
          <button
            type="button"
            className="botao botao--discreto valores__calcular"
            disabled={!prontas.length || calculando !== null || salvando}
            title={
              prontas.length
                ? `Salva e calcula pela API: ${prontas.map((s) => s.nome).join(', ')}. A comissão % de cada uma vai no cálculo.`
                : 'Nenhuma seguradora desta cotação está com a integração pronta (passe o mouse no selo API de cada uma).'
            }
            onClick={() => void calcular(c)}
          >
            {calculando === c.id ? 'Calculando…' : `Calcular pela API${prontas.length ? ` (${prontas.length})` : ''}`}
          </button>
        );
      })()}
    </div>
  );
}
