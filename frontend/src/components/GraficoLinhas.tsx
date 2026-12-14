'use client';

import { useEffect, useRef, useState } from 'react';
import { porcento } from '@/lib/formatos';

/**
 * Gráfico de linhas em SVG (usuário, 12/11/2026: dashboard Comparativo). Sem biblioteca: um eixo só,
 * linhas de 2px nas cores de série do tema (--serie-N, validadas por script), grade discreta,
 * rótulo direto no fim de cada linha e, ao passar o mouse, linha-guia + pontos + tooltip com os
 * valores do mês. Mede a própria largura (ResizeObserver) para o texto não distorcer.
 */

export interface SerieLinha {
  nome: string;
  /** Variável CSS da cor, ex.: "var(--serie-1)". */
  cor: string;
  valores: number[];
  /** Rótulo do ponto no tooltip (ex.: "out/2026"); senão o rótulo do eixo X. */
  rotulos?: string[];
  /** Série em destaque (a atual): rótulo direto em negrito. */
  destaque?: boolean;
}

interface Props {
  titulo: string;
  rotulosX: string[];
  series: SerieLinha[];
  formatar: (v: number) => string;
  formatarEixo?: (v: number) => string;
  /** Altura fixa em px; sem ela o gráfico ocupa a altura do contêiner (flex). */
  altura?: number;
  /** false = o título fica no cabeçalho do cartão (o do gráfico some, mas segue no aria-label). */
  mostrarTitulo?: boolean;
  /** Índice do eixo X destacado (faixa de fundo + rótulo em negrito), ex.: o mês do filtro. */
  marcar?: number;
}

const ML = 62;
const MR = 40;
const MT = 8;
const MB = 20;

/** Topo "redondo" do eixo e o passo de 4 divisões. */
function escala(max: number): { topo: number; passo: number } {
  if (max <= 0) return { topo: 4, passo: 1 };
  const bruto = (max * 1.05) / 4;
  const p10 = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * p10).find((m) => m >= bruto)!;
  return { topo: passo * 4, passo };
}

export function GraficoLinhas({ titulo, rotulosX, series, formatar, formatarEixo = formatar, altura, mostrarTitulo = true, marcar }: Props): React.JSX.Element {
  const caixa = useRef<HTMLDivElement>(null);
  const [tamanho, setTamanho] = useState({ w: 0, h: 0 });
  const [foco, setFoco] = useState<number | null>(null);

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTamanho({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = rotulosX.length;
  const W = tamanho.w;
  const H = altura ?? tamanho.h;
  const { topo, passo } = escala(Math.max(0, ...series.flatMap((s) => s.valores)));
  const x = (i: number) => ML + (n > 1 ? (i * (W - ML - MR)) / (n - 1) : (W - ML - MR) / 2);
  const y = (v: number) => MT + (H - MT - MB) * (1 - v / topo);
  const caminho = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');

  // Série pode ser mais curta que o eixo (ciclo em andamento): a linha para no último valor.
  // Rótulo direto no fim de cada linha; os que ficariam colados (mesmo x) são afastados.
  const fins = series
    .map((s, k) => {
      const u = Math.min(s.valores.length, n) - 1;
      return { k, x: x(Math.max(0, u)) + 6, y: y(s.valores[u] ?? 0) + 4 };
    })
    .sort((a, b) => a.y - b.y);
  // Perto na horizontal (rótulo tem ~30px) e na vertical: desce o de baixo.
  for (let i = 1; i < fins.length; i++) if (Math.abs(fins[i]!.x - fins[i - 1]!.x) < 34 && fins[i]!.y - fins[i - 1]!.y < 12) fins[i]!.y = fins[i - 1]!.y + 12;
  const fim = new Map(fins.map((f) => [f.k, f]));

  function mover(e: React.PointerEvent<SVGRectElement>) {
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = n > 1 ? Math.round(((px - ML) / (W - ML - MR)) * (n - 1)) : 0;
    setFoco(Math.max(0, Math.min(n - 1, i)));
  }

  const ref = series[0];
  const temValor = (s: SerieLinha, i: number) => i < s.valores.length;
  const variacao =
    foco !== null && series.length === 2 && temValor(series[0]!, foco) && temValor(series[1]!, foco) && series[1]!.valores[foco]
      ? series[0]!.valores[foco]! / series[1]!.valores[foco]! - 1
      : null;

  return (
    <div className={`grafico-linhas${altura ? '' : ' grafico-linhas--flex'}`}>
      {mostrarTitulo && <h3 className="grafico-linhas__titulo">{titulo}</h3>}
      <div ref={caixa} className="grafico-linhas__area" style={altura ? { height: altura } : undefined}>
        {W > 0 && H > 0 && (
          <svg width={W} height={H} role="img" aria-label={`${titulo}: ${series.map((s) => s.nome).join(' e ')}`}>
            {[0, 1, 2, 3, 4].map((k) => (
              <g key={k}>
                <line x1={ML} x2={W - MR} y1={y(passo * k)} y2={y(passo * k)} stroke="var(--grade)" />
                <text x={ML - 6} y={y(passo * k) + 4} textAnchor="end" className="grafico-linhas__eixo">
                  {formatarEixo(passo * k)}
                </text>
              </g>
            ))}
            {marcar !== undefined && marcar >= 0 && marcar < n && (
              <rect
                x={x(marcar) - (n > 1 ? (W - ML - MR) / (n - 1) / 2 : 12)}
                y={MT}
                width={n > 1 ? (W - ML - MR) / (n - 1) : 24}
                height={H - MT - MB}
                className="grafico-linhas__marca"
              />
            )}
            {rotulosX.map((r, i) => (
              <text
                key={r + i}
                x={x(i)}
                y={H - 4}
                textAnchor="middle"
                className={`grafico-linhas__eixo${i === marcar ? ' grafico-linhas__eixo--marcado' : ''}`}
              >
                {r}
              </text>
            ))}
            {/* A série de comparação (anterior) primeiro; a atual por cima. */}
            {[...series].reverse().map((s) => (
              <path key={s.nome} d={caminho(s.valores)} fill="none" stroke={s.cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {series.map((s, k) => (
              <text key={s.nome} x={fim.get(k)!.x} y={fim.get(k)!.y} className={`grafico-linhas__fim${s.destaque ? ' grafico-linhas__fim--destaque' : ''}`}>
                {s.nome}
              </text>
            ))}
            {foco !== null && (
              <g>
                <line x1={x(foco)} x2={x(foco)} y1={MT} y2={H - MB} stroke="var(--eixo-texto)" strokeDasharray="3 3" />
                {series
                  .filter((s) => temValor(s, foco))
                  .map((s) => (
                    <circle key={s.nome} cx={x(foco)} cy={y(s.valores[foco] ?? 0)} r={4.5} fill={s.cor} stroke="var(--surface)" strokeWidth={2} />
                  ))}
              </g>
            )}
            <rect
              x={ML - 16}
              y={0}
              width={Math.max(0, W - ML - MR + 32)}
              height={H}
              fill="transparent"
              onPointerMove={mover}
              onPointerLeave={() => setFoco(null)}
            />
          </svg>
        )}
        {foco !== null && ref && (
          <div className="grafico-linhas__dica" style={x(foco) > W / 2 ? { right: W - x(foco) + 12 } : { left: x(foco) + 12 }} role="status">
            {series.map((s) => (
              <div key={s.nome}>
                <i style={{ background: s.cor }} />
                {s.rotulos?.[foco] ?? `${rotulosX[foco]} · ${s.nome}`}:{' '}
                <strong>{temValor(s, foco) ? formatar(s.valores[foco] ?? 0) : 'ainda sem dados'}</strong>
              </div>
            ))}
            {variacao !== null && Number.isFinite(variacao) && (
              <div className={variacao >= 0 ? 'variacao variacao--alta' : 'variacao variacao--baixa'}>
                {variacao >= 0 ? '▲ +' : '▼ '}
                {porcento(variacao * 100)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
