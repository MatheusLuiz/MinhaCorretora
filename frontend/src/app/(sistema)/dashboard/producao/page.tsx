'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro, formatarMoeda, NOMES_MES, formatarData, formatarPercentual, nomeCiclo, porcento, emOrdemAlfabetica } from '@/lib/formatos';

/**
 * Dashboard de PRODUÇÃO (usuário, 11/11/2026: era "Dashboard de clientes"; filtro de mês e ano
 * acima dos cards). Produção do período = apólices com início de vigência no mês (ou no ano),
 * como o relatório de produção do Quiver. Regra da casa para dashboards: filtro, 3 números
 * grandes e UMA tabela com "Ver por", cabendo numa tela — a tabela rola por dentro.
 * Clicar numa linha abre a lista de clientes com aquele filtro e período (e de lá exporta em Excel).
 */

interface Resposta {
  /** Data do período: "vigencia" (início de vigência) ou "emissao" (07/12/2026). */
  data: string;
  produto: string;
  /** Filtro Ramo (09/12/2026): o filtrado (null = todos) e as opções. */
  ramo: number | null;
  ramos: { id: number; nome: string }[];
  periodo: string;
  recorte: string;
  anos: string[];
  /** ciclos da corretora (dez–nov) com produção, do mais recente: 2026 = dez/2025 a nov/2026. */
  ciclos: number[];
  /** O mesmo período um ano antes (até o mesmo dia, se em andamento): o "Ano passado" dos cards. */
  anterior: {
    de: string;
    ate: string;
    temDados: boolean;
    numeros: { apolices: number; canceladas: number; cartoes: number; clientes: number; premio: number };
    tipos: Record<number, number>;
  };
  numeros: { apolices: number; vigentes: number; canceladas: number; cartoes: number; clientes: number; premio: number };
  /** Apólices do período por tipo de seguro (um card cada). */
  tipos: { id: number; nome: string; apolices: number }[];
  /** Ramos fora da produção (Cartão, Consórcio): um card cada, com o ano passado. */
  foraProducao: { id: number; nome: string; apolices: number; anterior: number }[];
  verPor: string;
  opcoesVerPor: { valor: string; rotulo: string }[];
  linhas: { chave: string; rotulo: string; clientes: number; apolices: number; premio: number }[];
}

/** Períodos móveis até hoje (usuário, 11/11/2026), no select de ano; o mês fica travado. */
const MOVEIS = [
  { valor: '30d', rotulo: 'Últimos 30 dias', texto: 'últimos 30 dias' },
  { valor: '6m', rotulo: 'Últimos 6 meses', texto: 'últimos 6 meses' },
  { valor: '12m', rotulo: 'Últimos 12 meses (365 dias)', texto: 'últimos 12 meses' },
];

/** "Ano passado" quando o período comparado cai a partir do Ciclo 2025 (dez/2024): o Ciclo 2025/2026 compara com o
 *  2024/2025 (usuário, 08/12/2026). O filtro de Período continua só a partir do Ciclo 2026. */
const ANO_PASSADO_DESDE = '2024-12-01';

/** "Ano passado: 1.234 ▲ +5,0%" (usuário, 12/11/2026: comparativo com o ano anterior nos cards). */
function AnoPassado({ atual, anterior, fmt, tem }: { atual: number; anterior: number; fmt: (v: number) => string; tem: boolean }): React.JSX.Element {
  if (!tem) return <span className="numero__nota">Ano passado: sem dados</span>;
  const p = anterior ? (atual / anterior - 1) * 100 : null;
  // Duas linhas (o card é estreito): o valor do ano passado e, embaixo, a variação.
  return (
    <>
      <span className="numero__nota" title={`Ano passado: ${fmt === moedaCompacta ? formatarMoeda(anterior) : fmt(anterior)}`}>
        Ano passado: {fmt(anterior)}
      </span>
      {p !== null && (
        <span className={`numero__nota ${p >= 0 ? 'variacao variacao--alta' : 'variacao variacao--baixa'}`}>
          {p >= 0 ? '▲ +' : '▼ '}
          {porcento(p)}
        </span>
      )}
    </>
  );
}
/** Prêmio do ano passado em milhões, sem o "R$" (o card já é de prêmio), para caber: "21,95 mi". */
const moedaCompacta = (v: number) =>
  v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi` : formatarMoeda(v);

export default function DashboardProducao(): React.JSX.Element {
  const router = useRouter();
  const [verPor, setVerPor] = useState('grupo');
  /** "AAAA-MM" ou "AAAA"; vazio = o servidor escolhe o último mês com produção. */
  const [periodo, setPeriodo] = useState('');
  /**
   * Card clicado (usuário, 11/11/2026): "a" = nenhum (a tabela mostra toda a produção, com o Teleport; 07/12/2026),
   * "" = Propostas efetivadas (Escritório, Credi e Porto Atendimento), "t<id>" = tipo de seguro, "c" = canceladas,
   * "k" = cartões. A tabela mostra só ele.
   */
  const [recorte, setRecorte] = useState('a');
  /** Data do período (usuário, 07/12/2026): propostas vigentes (início de vigência) ou emitidas (data de emissão). */
  const [data, setData] = useState<'vigencia' | 'emissao'>('vigencia');
  /** Produto (usuário, 09/12/2026): Seguros por padrão; Consórcio mostra só as cotas de consórcio. */
  const [produto, setProduto] = useState<'seguros' | 'consorcio'>('seguros');
  /** Ramo (usuário, 09/12/2026: filtro em cima para ver por ramo); vazio = todos. */
  const [ramo, setRamo] = useState('');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const qs = new URLSearchParams({ verPor });
    if (periodo) qs.set('periodo', periodo);
    if (recorte) qs.set('recorte', recorte);
    if (data === 'emissao') qs.set('data', data);
    if (produto === 'consorcio') qs.set('produto', produto);
    if (ramo) qs.set('ramo', ramo);
    api<Resposta>(`/api/dashboard/producao?${qs}`)
      .then((r) => {
        if (cancelado) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [verPor, periodo, recorte, data, produto, ramo]);

  const atual = dados?.periodo ?? periodo;
  const movel = MOVEIS.find((m) => m.valor === atual);
  /** Ciclo escolhido no Período ("c2026" = dez/2025 a nov/2026; usuário, 12/11/2026). */
  const cicloSel = /^c\d{4}$/.test(atual) ? Number(atual.slice(1)) : null;
  /** Período "especial" (móvel ou ciclo): Mês e Ano mostram "—". */
  const especial = !!movel || cicloSel !== null;
  const ano = especial ? '' : atual.slice(0, 4);
  /** Ano usado ao escolher um mês com um período móvel marcado: o mais recente com produção. */
  const anoParaMes = ano || dados?.anos[0] || String(new Date().getFullYear());
  const mes = atual.length === 7 ? atual.slice(5, 7) : '';
  const nomePeriodo =
    cicloSel !== null
      ? `ciclo ${nomeCiclo(cicloSel).toLowerCase()}`
      : movel
        ? movel.texto
        : mes
          ? `${NOMES_MES[Number(mes) - 1]?.toLowerCase()} de ${ano}`
          : ano;
  const emPeriodo = cicloSel !== null ? `no ${nomePeriodo}` : movel ? `nos ${nomePeriodo}` : `em ${nomePeriodo}`;
  const ant = dados?.anterior && dados.anterior.de >= ANO_PASSADO_DESDE ? dados.anterior : undefined;
  const temAnt = !!ant?.temDados;
  /** Dica dos cards: qual é o período do "Ano passado". */
  const dicaAnt = ant
    ? `Ano passado = ${formatarData(ant.de)} a ${formatarData(new Date(Date.parse(`${ant.ate}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10))}`
    : '';

  const n = dados?.numeros;
  const totalApolices = dados?.linhas.reduce((s, l) => s + l.apolices, 0) ?? 0;
  const tituloVerPor = dados?.opcoesVerPor.find((o) => o.valor === verPor)?.rotulo ?? '';
  const porEmissao = (dados?.data ?? data) === 'emissao';
  /** Card principal (usuário, 07/12/2026): Escritório + Credi + Porto Atendimento, pela data escolhida. */
  const rotuloProducao = porEmissao ? 'Propostas emitidas' : 'Propostas vigentes';
  const nomeRecorte =
    recorte === 'a'
      ? ''
      : recorte === ''
        ? rotuloProducao
        : recorte === 'c'
          ? 'Canceladas'
          : recorte === 'k'
            ? 'Fora da produção'
            : ((recorte.startsWith('k')
                ? dados?.foraProducao.find((r) => `k${r.id}` === recorte)?.nome
                : dados?.tipos.find((t) => `t${t.id}` === recorte)?.nome) ?? '');

  /** Props de um card clicável: destaca ao passar o mouse; clicar mostra só ele na tabela (de novo = todas). */
  const card = (valor: string, titulo: string, marca = true) => ({
    className: `numero numero--clicavel${marca && recorte === valor ? ' numero--ativo' : ''}`,
    role: 'button' as const,
    tabIndex: 0,
    'aria-pressed': recorte === valor,
    title: `${recorte === valor ? 'Clique para ver toda a produção (com o Teleport)' : `Clique para ver só: ${titulo}`}${dicaAnt ? ` · ${dicaAnt}` : ''}`,
    onClick: () => setRecorte(recorte === valor ? 'a' : valor),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setRecorte(recorte === valor ? 'a' : valor);
      }
    },
  });

  /** Abre a lista de clientes filtrada pela linha (e pelo período). */
  function abrirClientes(l: { chave: string; rotulo: string }) {
    if (!dados) return;
    const qs = new URLSearchParams({
      verPor: dados.verPor,
      valor: l.chave,
      titulo: tituloVerPor,
      rotulo: `${l.rotulo}${nomeRecorte ? ` · ${nomeRecorte}` : ''} · ${nomePeriodo}`,
      periodo: dados.periodo,
    });
    if (dados.recorte) qs.set('recorte', dados.recorte);
    if (dados.data === 'emissao') qs.set('data', dados.data);
    if (dados.produto === 'consorcio') qs.set('produto', dados.produto);
    if (dados.ramo) qs.set('ramo', String(dados.ramo));
    router.push(`/clientes?${qs}`);
  }

  /** Excel do que está na tela: período + card marcado, uma linha por apólice (usuário, 11/11/2026). */
  const qsExportar = new URLSearchParams({ periodo: dados?.periodo ?? '' });
  if (dados?.recorte) qsExportar.set('recorte', dados.recorte);
  if (dados?.data === 'emissao') qsExportar.set('data', dados.data);
  if (dados?.produto === 'consorcio') qsExportar.set('produto', dados.produto);
  if (dados?.ramo) qsExportar.set('ramo', String(dados.ramo));
  const semLinhas = !dados || dados.linhas.length === 0;

  /*
   * Filtro (usuário, 11/11/2026): Mês e Ano como antes e, ao lado, o Período móvel separado.
   * Escolher um período móvel limpa mês/ano ("—"); escolher mês ou ano volta para eles.
   */
  const filtro = (
    <div className="filtro-periodo">
      <label className="ver-por">
        Mês
        <select value={especial ? '-' : mes} onChange={(e) => setPeriodo(e.target.value ? `${anoParaMes}-${e.target.value}` : anoParaMes)} disabled={!dados}>
          {especial && (
            <option value="-" disabled>
              —
            </option>
          )}
          <option value="">Ano inteiro</option>
          {NOMES_MES.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Ano
        <select value={especial ? '-' : ano} onChange={(e) => setPeriodo(mes ? `${e.target.value}-${mes}` : e.target.value)} disabled={!dados}>
          {especial && (
            <option value="-" disabled>
              —
            </option>
          )}
          {(dados?.anos ?? (ano ? [ano] : [])).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Período
        <select value={movel?.valor ?? (cicloSel !== null ? atual : '')} onChange={(e) => setPeriodo(e.target.value)} disabled={!dados}>
          <option value="">—</option>
          {/* ciclos da corretora dez–nov (usuário, 12/11/2026) */}
          {(dados?.ciclos ?? []).map((c) => (
            <option key={c} value={`c${c}`}>
              Ciclo {nomeCiclo(c)}
            </option>
          ))}
          {MOVEIS.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.rotulo}
            </option>
          ))}
        </select>
      </label>
      <label
        className="ver-por"
        title="Vigência: pelo início de vigência do seguro. Emissão: pela data em que a proposta foi gerada (mesmo sem o nº da apólice)."
      >
        Proposta
        <select value={data} onChange={(e) => setData(e.target.value === 'emissao' ? 'emissao' : 'vigencia')} disabled={!dados}>
          <option value="vigencia">Vigência</option>
          <option value="emissao">Emissão</option>
        </select>
      </label>
      <label className="ver-por">
        Produto
        <select
          value={produto}
          onChange={(e) => {
            setProduto(e.target.value === 'consorcio' ? 'consorcio' : 'seguros');
            setRecorte('a');
            setRamo('');
          }}
          disabled={!dados}
        >
          <option value="seguros">Seguros</option>
          <option value="consorcio">Consórcio</option>
        </select>
      </label>
      {/* Ramo (usuário, 09/12/2026): filtra cards e tabela; com um ramo, o card Cartão sai. */}
      <label className="ver-por">
        Ramo
        <select
          value={dados?.ramo != null ? String(dados.ramo) : ramo}
          onChange={(e) => {
            setRamo(e.target.value);
            setRecorte('a');
          }}
          disabled={!dados}
        >
          <option value="">Todos os ramos</option>
          {emOrdemAlfabetica(dados?.ramos ?? [], (r) => r.nome).map((r) => (
            <option key={r.id} value={String(r.id)}>
              {r.nome}
            </option>
          ))}
        </select>
      </label>
      <a
        className={`botao botao--discreto${semLinhas ? ' botao--inativo' : ''}`}
        href={`/api/dashboard/producao/exportar?${qsExportar}`}
        download
        aria-disabled={semLinhas}
        title={`Baixar em Excel as apólices ${emPeriodo}${nomeRecorte ? ` (${nomeRecorte})` : ''}, uma por linha`}
      >
        Exportar Excel
      </a>
    </div>
  );

  return (
    <div className="painel painel--tela painel--filtro-cheio">
      <CabecalhoPainel
        titulo="Produção"
        descricao={porEmissao ? 'Propostas pela data em que foram geradas' : 'Propostas pelo início de vigência'}
        acoes={filtro}
      />

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      {/* Cards (usuário, 11/11/2026): produção, um por tipo de seguro, prêmio e, no fim, canceladas e cartões — numa linha só. */}
      <div className="numeros numeros--compacto numeros--linha">
        {/* "Propostas efetivadas" (usuário, 11/11/2026: era "Apólices") */}
        <div {...card('', rotuloProducao)}>
          <span className="numero__rotulo">{rotuloProducao}</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.apolices) : '—'}</strong>
          <span className="numero__nota">{n ? `${formatarInteiro(n.clientes)} clientes` : ''}</span>
          {ant && <AnoPassado atual={n?.apolices ?? 0} anterior={ant.numeros.apolices} fmt={formatarInteiro} tem={temAnt} />}
        </div>
        {(dados?.tipos ?? []).map((t) => (
          <div key={t.id} {...card(`t${t.id}`, t.nome)}>
            <span className="numero__rotulo">{t.nome}</span>
            <strong className="numero__valor">{formatarInteiro(t.apolices)}</strong>
            <span className="numero__nota">
              {formatarPercentual(t.apolices, n?.apolices)} {porEmissao ? 'das emitidas' : 'das vigentes'}
            </span>
            {ant && <AnoPassado atual={t.apolices} anterior={ant.tipos[t.id] ?? 0} fmt={formatarInteiro} tem={temAnt} />}
          </div>
        ))}
        {/* Canceladas pelo mês do cancelamento (usuário, 08/12/2026): a proposta continua na produção do mês em que foi feita. */}
        <div {...card('c', 'Canceladas')}>
          <span className="numero__rotulo">Canceladas</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.canceladas) : '—'}</strong>
          <span className="numero__nota" title="Pelo mês do cancelamento. A proposta continua contando na produção do mês em que foi feita.">
            canceladas no período
          </span>
          {ant && <AnoPassado atual={n?.canceladas ?? 0} anterior={ant.numeros.canceladas} fmt={formatarInteiro} tem={temAnt} />}
        </div>
        {/* Um card por ramo fora da produção (usuário, 04/12/2026: Cartão e Consórcio separados, como nas abas da gestora). */}
        {(dados?.foraProducao ?? []).map((r) => (
          <div key={r.id} {...card(`k${r.id}`, r.nome)}>
            <span className="numero__rotulo">{r.nome}</span>
            <strong className="numero__valor">{formatarInteiro(r.apolices)}</strong>
            <span className="numero__nota">fora da produção</span>
            {ant && <AnoPassado atual={r.apolices} anterior={r.anterior} fmt={formatarInteiro} tem={temAnt} />}
          </div>
        ))}
        {/* Prêmio por último e com fonte menor (usuário, 11/11/2026): valores grandes encostavam na borda. */}
        <div {...card('', 'Prêmio líquido', false)}>
          <span className="numero__rotulo">Prêmio líquido</span>
          <strong className="numero__valor numero__valor--menor">{n ? formatarMoeda(n.premio) : '—'}</strong>
          {/* Texto curto (usuário, 09/12/2026: medo de o número crescer e estourar o card); a explicação fica no title. */}
          <span className="numero__nota" title="Média por apólice: prêmio líquido ÷ propostas do período">
            {n && n.apolices ? `por apólice ${formatarMoeda(n.premio / n.apolices)}` : ''}
          </span>
          {ant && <AnoPassado atual={n?.premio ?? 0} anterior={ant.numeros.premio} fmt={moedaCompacta} tem={temAnt} />}
        </div>
      </div>

      <section className="cartao cartao--tabela">
        <header className="cartao__cabecalho cartao__cabecalho--linha">
          <h2>
            Produção por {tituloVerPor.toLowerCase()}
            {nomeRecorte && <span className="dash-recorte"> · {nomeRecorte}</span>}
          </h2>
          <label className="ver-por">
            Ver por
            <select value={verPor} onChange={(e) => setVerPor(e.target.value)}>
              {emOrdemAlfabetica(dados?.opcoesVerPor ?? [{ valor: 'grupo', rotulo: 'Grupo de produção' }], (o) => o.rotulo).map((o) => (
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
                <th className="tabela__num">Clientes</th>
                <th className="tabela__num">{rotuloProducao}</th>
                <th className="tabela__num">% do total</th>
                <th className="tabela__num">Prêmio líquido</th>
              </tr>
            </thead>
            <tbody>
              {dados?.linhas.length === 0 && (
                <tr>
                  <td colSpan={5} className="cad-vazio">
                    Nenhuma proposta {porEmissao ? 'emitida' : 'vigente'} {emPeriodo}.
                  </td>
                </tr>
              )}
              {dados?.linhas.map((l) => (
                <tr
                  key={l.chave}
                  className="cad-linha--clicavel"
                  tabIndex={0}
                  onClick={() => abrirClientes(l)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') abrirClientes(l);
                  }}
                  title={`Ver os clientes de ${l.rotulo}`}
                >
                  <td className="dash-link">{l.rotulo}</td>
                  <td className="tabela__num">{formatarInteiro(l.clientes)}</td>
                  <td className="tabela__num">{formatarInteiro(l.apolices)}</td>
                  <td className="tabela__num">
                    <span className="barra-pct" style={{ '--pct': `${totalApolices ? (l.apolices / totalApolices) * 100 : 0}%` } as React.CSSProperties}>
                      {formatarPercentual(l.apolices, totalApolices)}
                    </span>
                  </td>
                  <td className="tabela__num">{formatarMoeda(l.premio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
