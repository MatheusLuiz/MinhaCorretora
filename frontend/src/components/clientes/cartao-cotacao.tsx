'use client';

/** Cartão de uma cotação na tela de valores: cabeçalho e as partes (resumo, principal, seguradoras). */
import { formatarData } from '@/lib/formatos';
import { ABERTA, rotuloStatus, lerValor, comissaoReais, ranking } from './valores-cotacao-dados';
import type { Cotacao } from './valores-cotacao-dados';
import type { ContextoValoresCotacao } from './use-valores-cotacao';
import { AdicionarSeguradora } from './cartao-adicionar-seguradora';
import { TabelaSeguradoras } from './cartao-tabela-seguradoras';
import { PrincipalCotacao } from './cartao-principal';
import { ResumoCotacao } from './cartao-resumo';

/** Números do cartão (ranking, produtores, travada...): só cálculo, sem estado. */
export function calcularCartao(c: Cotacao, v: ContextoValoresCotacao) {
  const { linhas, produtores, foco } = v;
  const ls = linhas[c.id] ?? [];
  const ps = produtores[c.id] ?? [];
  const top = ranking(ls);
  const posicao = new Map(top.map((t, i) => [t.seguradoraId, i + 1]));
  const travada = !ABERTA(c.status);
  const faltam = 3 - top.length;
  const pendentes = ls.filter((l) => l.status === 'Pendente').length;
  const atualTotal = c.renovacao?.premioTotal;
  const rotuloExtra = c.ramo.dados_veiculo ? 'Franquia' : 'Imp. segurada';
  // Base da divisão entre produtores: a linha em foco; senão, a 1ª colocada.
  const base = ls.find((l) => l.seguradoraId === foco[c.id]) ?? (top[0] ? ls.find((l) => l.seguradoraId === top[0]!.seguradoraId) : undefined);
  const comissaoBase = base ? comissaoReais(base) : null;
  const somaProd = Math.round(ps.reduce((t, p) => t + (lerValor(p.percentual) || 0), 0) * 100) / 100;
  const usados = new Set(ps.map((p) => p.chave));
  const corretora = c.opcoesProdutores.filter((o) => o.chave.startsWith('f'));
  const lojas = c.opcoesProdutores.filter((o) => o.chave.startsWith('l'));
  const temResumo = c.renovacao !== null || c.ramo.dados_veiculo;
  return { ls, ps, top, posicao, travada, faltam, pendentes, atualTotal, rotuloExtra, base, comissaoBase, somaProd, usados, corretora, lojas, temResumo };
}

export type CalculoCartao = ReturnType<typeof calcularCartao>;

export function CartaoCotacao({ c, v }: { c: Cotacao; v: ContextoValoresCotacao }): React.JSX.Element {
  const {} = v;
  const k = calcularCartao(c, v);
  const { travada, faltam, pendentes, temResumo } = k;

  return (
    <section key={c.id} className="cot" aria-labelledby={`cot-${c.id}`}>
      <header className="cot__cabecalho">
        <h3 id={`cot-${c.id}`}>
          {c.ramo.nome} <span>· {c.tipo}</span>
        </h3>
        <small className="texto-discreto">
          nº {c.id} · {formatarData(c.data)} · {c.responsavel}
        </small>
        <span className={`cot__situacao cot__situacao--${travada ? 'travada' : 'aberta'}`}>{rotuloStatus(c.status)}</span>
      </header>

      <div className={`cot__grade${temResumo ? '' : ' cot__grade--sem-resumo'}`}>
        {temResumo && <ResumoCotacao c={c} v={v} />}

        <PrincipalCotacao c={c} v={v} k={k} />
      </div>

      {/* Tabela das seguradoras na largura toda (usuário, 24/11/2026: "ficou muito ruim o layout"; dentro da
          coluna da direita, sobrava uma faixa vazia à esquerda, embaixo do resumo do veículo). */}
      <div className="cot__seguradoras">
        {faltam > 0 && !travada && (
          <p className="valores__falta" role="status">
            {pendentes >= faltam
              ? `Informe o prêmio de mais ${faltam} seguradora${faltam > 1 ? 's' : ''} para fechar as 3 melhores.`
              : `Para ter as 3 melhores, inclua mais seguradora${faltam - pendentes > 1 ? 's' : ''} na cotação (abaixo).`}
          </p>
        )}

        <TabelaSeguradoras c={c} v={v} k={k} />

        {!travada && <AdicionarSeguradora c={c} v={v} k={k} />}
      </div>
    </section>
  );
}
