'use client';

import { useEffect, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro, formatarMoeda } from '@/lib/formatos';

/**
 * Dashboard de PROJEÇÃO DE RENOVAÇÃO (usuário, 12/11/2026). Ciclo da corretora = dezembro a novembro.
 * Tudo o que foi produzido no ciclo anterior (seguro novo, prospecção e renovação; sem canceladas e
 * sem cartões) vira 100% projeção de renovação no ciclo, no mesmo mês + 1 ano. Renovado = apólices
 * do ciclo com tipo Renovação (o tipo vem do Quiver). Regra da casa: 3 números + UMA tabela "Ver por",
 * cabendo numa tela. Clicar numa linha baixa em Excel as apólices a renovar dela.
 */

interface Linha {
  chave: string;
  rotulo: string;
  projetado: number;
  renovado: number;
  premioProjetado: number;
  premioRenovado: number;
}

interface Resposta {
  ciclo: number;
  ciclos: number[];
  mesAtual: string;
  numeros: { projetado: number; renovado: number; projetadoAte: number; premioProjetado: number; premioRenovado: number };
  verPor: string;
  opcoesVerPor: { valor: string; rotulo: string }[];
  linhas: Linha[];
}

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "2026-12" → "Dezembro/2026" */
const nomeMes = (aaaamm: string) => `${MESES[Number(aaaamm.slice(5, 7)) - 1]}/${aaaamm.slice(0, 4)}`;
/** Ciclo 2027 → "Dez/2026 – Nov/2027" */
const nomeCiclo = (c: number) => `Dez/${c - 1} – Nov/${c}`;
/** "12,3%" */
const pct = (parte: number, total: number) => (total ? `${((parte / total) * 100).toFixed(1).replace('.', ',')}%` : '—');

export default function DashboardProjecao(): React.JSX.Element {
  const [ciclo, setCiclo] = useState('');
  const [verPor, setVerPor] = useState('mes');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const qs = new URLSearchParams({ verPor });
    if (ciclo) qs.set('ciclo', ciclo);
    api<Resposta>(`/api/dashboard/projecao?${qs}`)
      .then((r) => {
        if (cancelado) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [ciclo, verPor]);

  const n = dados?.numeros;
  const porMes = dados?.verPor === 'mes';
  const tituloVerPor = dados?.opcoesVerPor.find((o) => o.valor === verPor)?.rotulo ?? '';
  // Mês atual dentro do ciclo? Então o % compara com o projetado até ele; ciclo futuro = ainda não começou.
  const inicioCiclo = dados ? `${dados.ciclo - 1}-12` : '';
  const fimCiclo = dados ? `${dados.ciclo}-11` : '';
  const cicloFuturo = !!dados && dados.mesAtual < inicioCiclo;
  const cicloEmCurso = !!dados && dados.mesAtual >= inicioCiclo && dados.mesAtual <= fimCiclo;
  const baseComparacao = n ? (cicloEmCurso ? n.projetadoAte : n.projetado) : 0;
  const mesCurto = dados ? `${MESES_CURTOS[Number(dados.mesAtual.slice(5, 7)) - 1]}/${dados.mesAtual.slice(0, 4)}` : '';

  /** Excel das apólices a renovar: tudo (sem linha) ou só a linha clicada. */
  function exportar(l?: Linha) {
    if (!dados) return;
    const qs = new URLSearchParams({ ciclo: String(dados.ciclo) });
    if (l) {
      qs.set('verPor', dados.verPor);
      qs.set('valor', l.chave);
    }
    // Download (não é navegação): um link temporário com "download".
    const a = document.createElement('a');
    a.href = `/api/dashboard/projecao/exportar?${qs}`;
    a.download = '';
    a.click();
  }

  const filtro = (
    <div className="filtro-periodo">
      <label className="ver-por">
        Ciclo
        <select value={dados?.ciclo ?? ciclo} onChange={(e) => setCiclo(e.target.value)} disabled={!dados}>
          {(dados?.ciclos ?? []).map((c) => (
            <option key={c} value={c}>
              {nomeCiclo(c)}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="botao botao--discreto" onClick={() => exportar()} disabled={!n?.projetado} title="Baixar em Excel todas as apólices a renovar do ciclo">
        Exportar Excel
      </button>
    </div>
  );

  return (
    <div className="painel painel--tela">
      <CabecalhoPainel titulo="Projeção de renovação" descricao="Produção do ciclo anterior (dez–nov) que renova neste ciclo" acoes={filtro} />

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="numeros numeros--compacto">
        <div className="numero">
          <span className="numero__rotulo">Projeção de renovação</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.projetado) : '—'}</strong>
          <span className="numero__nota">{dados ? `produção de ${nomeCiclo(dados.ciclo - 1)}` : ''}</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Prêmio projetado</span>
          <strong className="numero__valor numero__valor--menor">{n ? formatarMoeda(n.premioProjetado) : '—'}</strong>
          <span className="numero__nota">{n && n.projetado ? `média ${formatarMoeda(n.premioProjetado / n.projetado)}` : ''}</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Renovado</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.renovado) : '—'}</strong>
          <span className="numero__nota">{n ? formatarMoeda(n.premioRenovado) : ''}</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Atingido</span>
          <strong className="numero__valor">{n ? (cicloFuturo ? '—' : pct(n.renovado, baseComparacao)) : '—'}</strong>
          <span className="numero__nota">
            {!n ? '' : cicloFuturo ? 'o ciclo ainda não começou' : cicloEmCurso ? `do projetado até ${mesCurto}` : 'do projetado no ciclo'}
          </span>
        </div>
      </div>

      <section className="cartao cartao--tabela">
        <header className="cartao__cabecalho cartao__cabecalho--linha">
          <h2>Projeção por {tituloVerPor.toLowerCase()}</h2>
          <label className="ver-por">
            Ver por
            <select value={verPor} onChange={(e) => setVerPor(e.target.value)}>
              {(dados?.opcoesVerPor ?? [{ valor: 'mes', rotulo: 'Mês' }]).map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </label>
        </header>
        <div className="tabela-rolante cartao__rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>{tituloVerPor}</th>
                <th className="tabela__num">Projetado</th>
                <th className="tabela__num">Renovado</th>
                <th className="tabela__num">% renovado</th>
                <th className="tabela__num">Prêmio projetado</th>
                <th className="tabela__num">Prêmio renovado</th>
              </tr>
            </thead>
            <tbody>
              {dados?.linhas.length === 0 && (
                <tr>
                  <td colSpan={6} className="cad-vazio">
                    Sem produção no ciclo anterior para projetar.
                  </td>
                </tr>
              )}
              {dados?.linhas.map((l) => {
                // Mês que ainda não chegou: sem % (não é "0% renovado").
                const futuro = porMes && l.chave > dados.mesAtual;
                const p = l.projetado ? Math.min(100, (l.renovado / l.projetado) * 100) : 0;
                return (
                  <tr
                    key={l.chave}
                    className="cad-linha--clicavel"
                    tabIndex={0}
                    onClick={() => exportar(l)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') exportar(l);
                    }}
                    title={`Baixar em Excel as apólices a renovar de ${porMes ? nomeMes(l.chave) : l.rotulo}`}
                  >
                    <td className="dash-link">{porMes ? nomeMes(l.rotulo) : l.rotulo}</td>
                    <td className="tabela__num">{formatarInteiro(l.projetado)}</td>
                    <td className="tabela__num">{futuro ? '—' : formatarInteiro(l.renovado)}</td>
                    <td className="tabela__num">
                      {futuro ? (
                        '—'
                      ) : (
                        <span className="barra-pct" style={{ '--pct': `${p}%` } as React.CSSProperties}>
                          {pct(l.renovado, l.projetado)}
                        </span>
                      )}
                    </td>
                    <td className="tabela__num">{formatarMoeda(l.premioProjetado)}</td>
                    <td className="tabela__num">{futuro ? '—' : formatarMoeda(l.premioRenovado)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
