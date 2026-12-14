'use client';

import { useEffect, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarInteiro, formatarMoeda, formatarPercentual, mesAnoCurto, nomeCiclo, emOrdemAlfabetica } from '@/lib/formatos';

/**
 * Dashboard COMISSÃO SEM VÍNCULO (usuário, 03/12/2026: "preciso de uma dashboard que me mostre as comissões pagas sem
 * vínculos"). Comissão dos extratos que não casou com apólice do sistema, no ciclo dez–nov, em UMA tela sem rolar
 * ("ficou muito grande, tenho que ficar rolando"): cards por situação; à esquerda a lista das apólices (as 300 de maior
 * valor; o Excel traz todas) e, à direita, mês a mês (o "por seguradora" saiu: o filtro do topo já faz isso). Cada tabela rola por dentro.
 */

interface Resposta {
  ciclo: number;
  ciclos: number[];
  seguradora: number | null;
  numeros: {
    recebido: number;
    ultimo: string | null;
    semVinculo: number;
    cliente: { valor: number; apolices: number };
    semCliente: { valor: number; apolices: number };
    semNumero: { valor: number };
  };
  porSeguradora: { id: number; nome: string; recebido: number; semVinculo: number; apolices: number }[];
  porMes: { mes: string; recebido: number; semVinculo: number }[];
  apolices: {
    seguradora: string;
    situacao: string;
    apolice: string | null;
    cliente: string | null;
    ramo: string | null;
    de: string;
    ate: string;
    linhas: number;
    valor: number;
  }[];
}

/** Rótulo curto da situação na tabela (o Excel leva o texto inteiro). */
const CURTA: Record<string, string> = {
  'Cliente cadastrado, falta a apólice': 'Falta a apólice',
  'Cliente não cadastrado': 'Cliente não cadastrado',
  'Sem nº de apólice': 'Sem nº (ajuste/bônus)',
};

export default function DashboardSemVinculo(): React.JSX.Element {
  const [ciclo, setCiclo] = useState('');
  const [seguradora, setSeguradora] = useState('');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const qs = new URLSearchParams();
    if (ciclo) qs.set('ciclo', ciclo);
    if (seguradora) qs.set('seguradora', seguradora);
    api<Resposta>(`/api/dashboard/sem-vinculo?${qs}`)
      .then((r) => {
        if (cancelado) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [ciclo, seguradora]);

  const n = dados?.numeros;
  const nomeSeguradora = dados?.porSeguradora.find((s) => String(s.id) === seguradora)?.nome ?? '';
  const maiorMes = Math.max(1, ...(dados?.porMes.map((m) => m.semVinculo) ?? [0]));
  const recorte = nomeSeguradora && <span className="dash-recorte"> · {nomeSeguradora}</span>;

  const filtro = (
    <div className="filtro-periodo">
      <label className="ver-por">
        Ciclo
        <select value={String(dados?.ciclo ?? ciclo)} onChange={(e) => setCiclo(e.target.value)} disabled={!dados}>
          {(dados?.ciclos ?? []).map((c) => (
            <option key={c} value={c}>
              {nomeCiclo(c)}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Seguradora
        <select value={seguradora} onChange={(e) => setSeguradora(e.target.value)} disabled={!dados}>
          <option value="">Todas</option>
          {/* Só as seguradoras com pendência no ciclo (usuário, 10/12/2026: "as que não tiverem pendência devem sumir do
              filtro, e conforme for aparecendo ela volta"); a escolhida fica, mesmo zerada. */}
          {emOrdemAlfabetica((dados?.porSeguradora ?? []).filter((s) => s.semVinculo > 0 || String(s.id) === seguradora), (s) => s.nome).map((s) => (
            <option key={s.id} value={s.id}>
              {s.nome}
            </option>
          ))}
        </select>
      </label>
      <a
        className={`botao botao--discreto${!dados ? ' botao--inativo' : ''}`}
        href={`/api/dashboard/sem-vinculo/excel?${new URLSearchParams(
          Object.entries({ ciclo: String(dados?.ciclo ?? ciclo), seguradora }).filter(([, v]) => v),
        )}`}
        download
        aria-disabled={!dados}
        title="Baixar em Excel TODAS as apólices sem vínculo do filtro (para cadastrar ou corrigir no Quiver)"
      >
        Excel
      </a>
    </div>
  );

  return (
    <div className="painel painel--tela painel--sem-vinculo">
      <CabecalhoPainel titulo="Comissão sem vínculo" descricao="Comissão paga que não está ligada a nenhuma apólice do sistema" acoes={filtro} />

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="numeros numeros--compacto">
        <div className="numero">
          <span className="numero__rotulo">Sem vínculo{nomeSeguradora && ` · ${nomeSeguradora}`}</span>
          <strong className="numero__valor">{n ? formatarMoeda(n.semVinculo) : '—'}</strong>
          <span className="numero__nota">{n ? `${formatarPercentual(n.semVinculo, n.recebido)} de ${formatarMoeda(n.recebido)} recebidos` : ''}</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Cliente cadastrado, falta a apólice</span>
          <strong className="numero__valor">{n ? formatarMoeda(n.cliente.valor) : '—'}</strong>
          <span className="numero__nota">{n ? `${formatarInteiro(n.cliente.apolices)} apólices para importar ou corrigir` : ''}</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Cliente não cadastrado</span>
          <strong className="numero__valor">{n ? formatarMoeda(n.semCliente.valor) : '—'}</strong>
          <span className="numero__nota">{n ? `${formatarInteiro(n.semCliente.apolices)} apólices` : ''}</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Sem nº de apólice</span>
          <strong className="numero__valor">{n ? formatarMoeda(n.semNumero.valor) : '—'}</strong>
          <span className="numero__nota">ajuste, bônus, campanha, bloco</span>
        </div>
      </div>

      <div className="sv-corpo">
        <section className="cartao cartao--tabela">
          <header className="cartao__cabecalho cartao__cabecalho--linha">
            <h2>Apólices sem vínculo{recorte}</h2>
            {dados && dados.apolices.length >= 300 && <span className="numero__nota">as 300 maiores; o Excel traz todas</span>}
          </header>
          <div className="tabela-rolante cartao__rolagem">
            <table className="tabela sv-tabela">
              <thead>
                <tr>
                  {!nomeSeguradora && <th>Seguradora</th>}
                  <th>Apólice (extrato)</th>
                  <th>Cliente (extrato)</th>
                  <th>Situação</th>
                  <th>Pagamento</th>
                  <th className="tabela__num">Comissão</th>
                </tr>
              </thead>
              <tbody>
                {dados?.apolices.length === 0 && (
                  <tr>
                    <td colSpan={6} className="cad-vazio">
                      Nenhuma comissão sem vínculo no filtro.
                    </td>
                  </tr>
                )}
                {dados?.apolices.map((a, i) => (
                  <tr key={`${a.seguradora}-${a.apolice ?? 'sem'}-${a.situacao}-${i}`}>
                    {!nomeSeguradora && <td>{a.seguradora}</td>}
                    <td>{a.apolice ?? '—'}</td>
                    <td className="sv-quebra" title={a.ramo ?? undefined}>
                      {a.cliente ?? '—'}
                    </td>
                    <td className="sv-quebra">{CURTA[a.situacao] ?? a.situacao}</td>
                    <td title={a.linhas > 1 ? `${a.linhas} lançamentos` : undefined}>
                      {a.de === a.ate ? formatarData(a.de) : `${formatarData(a.de).slice(0, 5)} a ${formatarData(a.ate)}`}
                    </td>
                    <td className="tabela__num">{formatarMoeda(a.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* "Por seguradora" saiu (usuário, 03/12/2026: o filtro Seguradora do topo já faz isso) */}
        <div className="sv-lado">
          <section className="cartao cartao--tabela">
            <header className="cartao__cabecalho">
              <h2>Mês a mês{recorte}</h2>
            </header>
            <div className="tabela-rolante cartao__rolagem">
              <table className="tabela sv-tabela">
                <thead>
                  <tr>
                    <th>Mês</th>
                    <th className="tabela__num">Sem vínculo</th>
                  </tr>
                </thead>
                <tbody>
                  {dados?.porMes.map((m) => (
                    <tr key={m.mes}>
                      <td>{mesAnoCurto(m.mes)}</td>
                      <td className="tabela__num">
                        <span
                          className="barra-pct sv-barra"
                          style={{ '--pct': `${(m.semVinculo / maiorMes) * 100}%` } as React.CSSProperties}
                          title={`de ${formatarMoeda(m.recebido)} recebidos no mês`}
                        >
                          {formatarMoeda(m.semVinculo)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
