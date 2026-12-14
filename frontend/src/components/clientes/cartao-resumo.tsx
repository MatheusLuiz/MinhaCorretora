'use client';

/** Cartão da cotação: resumo da renovação (apólice atual) e do veículo. */
import { formatarData, formatarMoedaCentavos } from '@/lib/formatos';
import { USO } from './valores-cotacao-dados';
import type { Cotacao } from './valores-cotacao-dados';
import type { ContextoValoresCotacao } from './use-valores-cotacao';

export function ResumoCotacao({ c, v }: { c: Cotacao; v: ContextoValoresCotacao }): React.JSX.Element {
  const { aoEditarVeiculo } = v;
  return (
    <aside className="cot__resumo" aria-label="Resumo da cotação">
      {c.renovacao && (
        <div className="cot__cartao">
          <h4>Apólice atual</h4>
          <strong className="cot__destaque">
            {c.renovacao.seguradora}
            {c.renovacao.numero && <small> nº {c.renovacao.numero}</small>}
          </strong>
          <p className={`cot__linha${c.renovacao.diasParaVencer <= 15 ? ' cot__urgente' : ''}`}>
            <span>Vence</span> {formatarData(c.renovacao.fimVigencia)}{' '}
            <small>
              {c.renovacao.diasParaVencer >= 0
                ? `(em ${c.renovacao.diasParaVencer} dia${c.renovacao.diasParaVencer === 1 ? '' : 's'})`
                : `(venceu há ${-c.renovacao.diasParaVencer} dias)`}
            </small>
          </p>
          <p className="cot__linha">
            <span>Prêmio</span> {c.renovacao.premioTotal !== null ? formatarMoedaCentavos(c.renovacao.premioTotal) : '—'}
            {c.renovacao.premioLiquido !== null && <small> · líq. {formatarMoedaCentavos(c.renovacao.premioLiquido)}</small>}
          </p>
          <p className="cot__linha">
            <span>Produtor</span> {c.renovacao.produtor ?? '—'} <small>· {c.renovacao.grupo}</small>
          </p>
          <p className="cot__linha">
            <span>Canal</span> {c.renovacao.canal ?? '—'}
          </p>
        </div>
      )}

      {c.ramo.dados_veiculo && (
        <div className="cot__cartao">
          <h4>
            Veículo
            {aoEditarVeiculo && (
              <button type="button" className="cot__link" onClick={() => aoEditarVeiculo(c.id)}>
                {c.veiculo ? 'Editar' : 'Preencher'}
              </button>
            )}
          </h4>
          {c.veiculo ? (
            <>
              <strong className="cot__destaque">{c.veiculo.descricao ?? 'Modelo não informado'}</strong>
              <p className="cot__linha">
                {[c.veiculo.ano, c.veiculo.placa, c.veiculo.zeroKm ? '0 km' : null].filter(Boolean).join(' · ') || 'Ano e placa não informados'}
              </p>
              <p className="cot__linha">
                <span>FIPE</span> {c.veiculo.fipe !== null ? formatarMoedaCentavos(c.veiculo.fipe) : '—'}
              </p>
              <p className="cot__linha">
                <span>Pernoite</span> {c.veiculo.cepPernoite ? c.veiculo.cepPernoite.replace(/^(\d{5})(\d{3})$/, '$1-$2') : '—'}{' '}
                <small>· {USO[c.veiculo.uso] ?? c.veiculo.uso}</small>
              </p>
            </>
          ) : (
            <p className="cot__vazio">Ainda sem os dados do veículo e do perfil.</p>
          )}
        </div>
      )}
    </aside>
  );
}
