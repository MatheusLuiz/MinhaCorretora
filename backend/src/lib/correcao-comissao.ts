/**
 * Correção dos lançamentos de comissão errados do Quiver (usuário, 12/11/2026: "vamos tratar tudo o
 * que está errado"). A mesma regra da migration 20261112090000_correcao_comissao, para as cargas
 * futuras. Devolve o valor a gravar e, se corrigiu, o original e o motivo (o original nunca se perde).
 */

export interface ComissaoCorrigida {
  valor: number | null;
  /** Valor como veio do Quiver, só quando foi corrigido. */
  original: number | null;
  /** Como foi corrigido; null = valor do Quiver. */
  correcao: string | null;
}

/**
 * Comissão da APÓLICE (relatório de produção): maior que o prêmio e que, dividida por 100, dá até 40%
 * do prêmio = vírgula fora do lugar (R$ 108.776,00 num prêmio de R$ 5.438,81 → R$ 1.087,76).
 * Se nem assim fizer sentido, fica como veio (o dashboard deixa de fora).
 */
export function corrigirComissaoApolice(comissao: number | null, premioLiquido: number | null, premioTotal: number | null): ComissaoCorrigida {
  const premio = Math.max(premioLiquido ?? 0, premioTotal ?? 0);
  if (comissao !== null && comissao > premio && comissao / 100 <= 0.4 * premio) {
    return { valor: Math.round(comissao) / 100, original: comissao, correcao: 'vírgula (÷100)' };
  }
  return { valor: comissao, original: null, correcao: null };
}

/**
 * Parcela de comissão RECEBIDA: acima de R$ 1.000 e maior que o prêmio da linha → prêmio × percentual
 * da própria linha (Azul: R$ 20.654.027 = nº da apólice no campo → R$ 1.541,45 × 20% = R$ 308,29);
 * sem prêmio/percentual, vírgula (÷100) se der até R$ 5.000.
 */
export function corrigirComissaoRecebida(valor: number, premio: number | null, percentual: number | null): ComissaoCorrigida {
  if (!(valor > 1000 && valor > (premio ?? 0))) return { valor, original: null, correcao: null };
  if (premio && premio > 0 && percentual && percentual > 0 && percentual <= 100) {
    return { valor: Math.round(premio * percentual) / 100, original: valor, correcao: 'prêmio × %' };
  }
  if (valor / 100 <= 5000) return { valor: Math.round(valor) / 100, original: valor, correcao: 'vírgula (÷100)' };
  return { valor, original: null, correcao: null };
}

/**
 * Créditos SEM BAIXA (relatório de ocorrências) não têm prêmio para comparar (usuário, 13/11/2026: "pq
 * ainda continua alto os valores das comissões recebidas?"). O erro aparece por LOTE: num mesmo dia e
 * seguradora, quase todos os valores sem centavos e algum acima de R$ 1.000 (Porto 06/12/2024, Zurich
 * 06/12/2024, HDI 02, 07 e 13/01/2025: R$ 51.208,00 = R$ 512,08) → vírgula: os valores inteiros ÷100.
 * Devolve, por índice da lista, o valor corrigido (só dos que mudam).
 */
export function corrigirOcorrencias(linhas: { data: string; seguradora: string; valor: number }[]): Map<number, ComissaoCorrigida> {
  const inteiro = (v: number) => Number.isInteger(Math.round(v * 100) / 100);
  const lotes = new Map<string, number[]>();
  linhas.forEach((l, i) => {
    const k = `${l.data}|${l.seguradora}`;
    lotes.set(k, [...(lotes.get(k) ?? []), i]);
  });
  const fora = new Map<number, ComissaoCorrigida>();
  for (const idx of lotes.values()) {
    const inteiros = idx.filter((i) => inteiro(linhas[i]!.valor));
    if (inteiros.length < 0.8 * idx.length || !inteiros.some((i) => Math.abs(linhas[i]!.valor) >= 1000)) continue;
    for (const i of inteiros) {
      const v = linhas[i]!.valor;
      if (v !== 0) fora.set(i, { valor: v / 100, original: v, correcao: 'vírgula (÷100)' });
    }
  }
  return fora;
}
