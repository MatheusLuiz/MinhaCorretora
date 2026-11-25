'use client';

import { useEffect, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro, formatarMoeda } from '@/lib/formatos';

/**
 * Dashboard VENDAS DE CARROS × SEGUROS (usuário, 11/11/2026). Vendas das lojas (DTWH, carga
 * `npm run importar:vendas`) e quantas viraram seguro na corretora: o comprador tem apólice de
 * veículo com início de 7 dias antes a 45 depois da nota. Mesmo padrão do de Produção: filtro de mês e
 * ano, cards clicáveis (recortam a tabela) e UMA tabela com "Ver por" (loja, bandeira, vendedor, tipo).
 */

interface Resposta {
  periodo: string;
  anos: string[];
  recorte: string;
  numeros: { vendas: number; devolucoes: number; novos: number; usados: number; diretas: number; comSeguro: number; apolices: number; premio: number };
  janela: { antes: number; depois: number };
  verPor: string;
  opcoesVerPor: { valor: string; rotulo: string }[];
  linhas: { chave: string; rotulo: string; vendas: number; comSeguro: number; apolices: number }[];
}

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const pct = (parte: number, total: number | undefined) => (total ? `${((parte / total) * 100).toFixed(1).replace('.', ',')}%` : '—');
const NOME_RECORTE: Record<string, string> = { VN: 'Novos', VU: 'Usados', VD: 'Venda direta', s: 'Com seguro' };

export default function DashboardVendas(): React.JSX.Element {
  const [verPor, setVerPor] = useState('loja');
  const [periodo, setPeriodo] = useState('');
  const [recorte, setRecorte] = useState('');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const qs = new URLSearchParams({ verPor });
    if (periodo) qs.set('periodo', periodo);
    if (recorte) qs.set('recorte', recorte);
    api<Resposta>(`/api/dashboard/vendas?${qs}`)
      .then((r) => {
        if (cancelado) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [verPor, periodo, recorte]);

  const atual = dados?.periodo ?? periodo;
  const ano = atual.slice(0, 4);
  const mes = atual.length === 7 ? atual.slice(5, 7) : '';
  const n = dados?.numeros;
  const tituloVerPor = dados?.opcoesVerPor.find((o) => o.valor === verPor)?.rotulo ?? '';
  const nomeRecorte = NOME_RECORTE[recorte] ?? '';

  /** Card clicável: destaca ao passar o mouse; clicar mostra só ele na tabela (de novo = todas). */
  const card = (valor: string, titulo: string, marca = true) => ({
    className: `numero numero--clicavel${marca && recorte === valor ? ' numero--ativo' : ''}`,
    role: 'button' as const,
    tabIndex: 0,
    'aria-pressed': marca && recorte === valor,
    title: valor && recorte !== valor ? `Clique para ver só: ${titulo}` : 'Clique para ver todas as vendas',
    onClick: () => setRecorte(recorte === valor ? '' : valor),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setRecorte(recorte === valor ? '' : valor);
      }
    },
  });

  const filtro = (
    <div className="filtro-periodo">
      <label className="ver-por">
        Mês
        <select value={mes} onChange={(e) => setPeriodo(e.target.value ? `${ano}-${e.target.value}` : ano)} disabled={!dados}>
          <option value="">Ano inteiro</option>
          {MESES.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Ano
        <select value={ano} onChange={(e) => setPeriodo(mes ? `${e.target.value}-${mes}` : e.target.value)} disabled={!dados}>
          {(dados?.anos ?? [ano]).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <div className="painel painel--tela">
      <CabecalhoPainel titulo="Vendas × Seguros" descricao="Carros vendidos nas lojas e quantos viraram seguro" acoes={filtro} />

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="numeros numeros--compacto">
        <div {...card('', 'Carros vendidos')}>
          <span className="numero__rotulo">Carros vendidos</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.vendas) : '—'}</strong>
          <span className="numero__nota">{n ? `${formatarInteiro(n.devolucoes)} devoluções descontadas` : ''}</span>
        </div>
        <div {...card('VN', 'Novos')}>
          <span className="numero__rotulo">Novos</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.novos) : '—'}</strong>
          <span className="numero__nota">{n ? `${pct(n.novos, n.vendas)} das vendas` : ''}</span>
        </div>
        <div {...card('VU', 'Usados')}>
          <span className="numero__rotulo">Usados</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.usados) : '—'}</strong>
          <span className="numero__nota">{n ? `${pct(n.usados, n.vendas)} das vendas` : ''}</span>
        </div>
        <div {...card('VD', 'Venda direta')}>
          <span className="numero__rotulo">Venda direta</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.diretas) : '—'}</strong>
          <span className="numero__nota">{n ? `${pct(n.diretas, n.vendas)} (frotistas)` : ''}</span>
        </div>
        <div {...card('s', 'Com seguro')}>
          <span className="numero__rotulo">Com seguro</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.comSeguro) : '—'}</strong>
          <span className="numero__nota">{n ? `${pct(n.comSeguro, n.vendas)} de conversão` : ''}</span>
        </div>
        <div {...card('', 'Prêmio líquido', false)}>
          <span className="numero__rotulo">Prêmio líquido</span>
          <strong className="numero__valor">{n ? formatarMoeda(n.premio) : '—'}</strong>
          <span className="numero__nota">{n ? `${formatarInteiro(n.apolices)} apólices` : ''}</span>
        </div>
      </div>

      <section className="cartao cartao--tabela">
        <header className="cartao__cabecalho cartao__cabecalho--linha">
          <h2>
            Vendas por {tituloVerPor.toLowerCase()}
            {nomeRecorte && <span className="dash-recorte"> · {nomeRecorte}</span>}
          </h2>
          <label className="ver-por">
            Ver por
            <select value={verPor} onChange={(e) => setVerPor(e.target.value)}>
              {(dados?.opcoesVerPor ?? [{ valor: 'loja', rotulo: 'Loja' }]).map((o) => (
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
                <th className="tabela__num">Carros vendidos</th>
                <th className="tabela__num">Com seguro</th>
                <th className="tabela__num" title={dados ? `Apólice de veículo do comprador com início de ${dados.janela.antes} dias antes a ${dados.janela.depois} dias depois da nota` : undefined}>
                  Conversão
                </th>
                <th className="tabela__num">Apólices</th>
              </tr>
            </thead>
            <tbody>
              {dados?.linhas.length === 0 && (
                <tr>
                  <td colSpan={5} className="cad-vazio">
                    Nenhuma venda no período. Carregue o mês com <code>npm run importar:vendas</code>.
                  </td>
                </tr>
              )}
              {dados?.linhas.map((l) => (
                <tr key={l.chave}>
                  <td>{l.rotulo}</td>
                  <td className="tabela__num">{formatarInteiro(l.vendas)}</td>
                  <td className="tabela__num">{formatarInteiro(l.comSeguro)}</td>
                  <td className="tabela__num">
                    <span className="barra-pct" style={{ '--pct': `${l.vendas > 0 ? Math.min(100, (l.comSeguro / l.vendas) * 100) : 0}%` } as React.CSSProperties}>
                      {pct(l.comSeguro, l.vendas > 0 ? l.vendas : undefined)}
                    </span>
                  </td>
                  <td className="tabela__num">{formatarInteiro(l.apolices)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
