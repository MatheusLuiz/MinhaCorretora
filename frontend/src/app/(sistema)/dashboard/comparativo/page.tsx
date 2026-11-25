'use client';

import { useEffect, useState } from 'react';

import { GraficoLinhas } from '@/components/GraficoLinhas';
import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro, formatarMoeda } from '@/lib/formatos';

/**
 * Dashboard COMPARATIVO (usuário, 12/11/2026, a partir do desenho do chefe): um ciclo da corretora
 * (dezembro a novembro) contra o anterior. À esquerda a tabela de indicadores; à direita os três
 * gráficos por mês (propostas efetivadas, prêmio líquido, comissão), uma linha por ciclo.
 * Ciclo em andamento: os dois ciclos só até o último mês com produção (comparação justa).
 */

interface Resumo {
  propostas: number;
  segurados: number;
  premioTotal: number;
  premioLiquido: number;
  comissao: number;
  autoMedio: number;
  /** Prêmio total médio por apólice (card do ramo filtrado). */
  premioMedio: number;
  /** Comissão maior que o prêmio: fora da conta (erro de lançamento no Quiver). */
  /** Comissão lançada no Quiver (só os lançamentos certos); "comissao" é a PREVISTA. */
  comissaoLancada: number;
  /** Comissão recebida no período dos cards (data do recebimento). */
  comissaoRecebida: number;
  /** Parcelas com vencimento no período (recebidas + pendentes). */
  comissaoAReceber: number;
  comissaoFora: { apolices: number; valor: number };
  /** Apólices sem comissão lançada (só no Teleport ou 0 no Quiver) e o prêmio líquido delas. */
  semComissao: { apolices: number; premio: number };
}
interface Mes {
  mes: string;
  propostas: number;
  premioLiquido: number;
  comissao: number;
  /** Comissão recebida no mês (data de recebimento, relatório de comissões recebidas do Quiver). */
  comissaoRecebida: number;
}
interface Resposta {
  ciclo: number;
  ciclos: number[];
  /** Ramos com produção nos dois ciclos (filtro Ramo) e o filtrado (null = todos). */
  ramos: { id: number; nome: string }[];
  ramo: number | null;
  /** Grupos de produção (filtro Grupo) e o filtrado (null = todos). */
  grupos: { id: number; nome: string }[];
  grupo: number | null;
  meses: { de: string; ate: string; quantidade: number };
  /** Mês em andamento: os cards vão até este dia ("AAAA-MM-DD") nos dois anos; null = meses inteiros. */
  ateDia: string | null;
  /** false = o ciclo anterior não está no banco (nada a comparar). */
  temAnterior: boolean;
  /** Mês dos cards ("AAAA-MM") ou null = ciclo inteiro. */
  mes: string | null;
  atual: Resumo;
  anterior: Resumo;
  mensal: { atual: Mes[]; anterior: Mes[] };
  /** Comissão recebida: parcelas fora do gráfico (valor errado) e o último recebimento importado. */
  recebida: { fora: { parcelas: number; valor: number; semBaixa: number }; ultimoRecebimento: string | null };
  /** Relatório de comissões pendentes do Quiver: sem ele a "a receber" só tem as parcelas já recebidas. */
  pendentes: { carregadas: boolean; importadoEm: string | null };
}

const MESES_NOMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-10" → "out/2026" */
const mesAno = (aaaamm: string) => `${MESES[Number(aaaamm.slice(5, 7)) - 1]}/${aaaamm.slice(0, 4)}`;
/** Ciclo 2026 → "Dez/2025 – Nov/2026" */
const nomeCiclo = (c: number) => `Dez/${c - 1} – Nov/${c}`;
/** Eixo: "R$ 2,5 mi", "R$ 800 mil" */
const moedaCurta = (v: number) =>
  v >= 1e6
    ? `R$ ${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
    : v >= 1e3
      ? `R$ ${Math.round(v / 1e3).toLocaleString('pt-BR')} mil`
      : `R$ ${Math.round(v)}`;
/** Valor do ano passado no card: milhões em "R$ 22,61 mi" para caber (o completo fica no title). */
const milhoes = (v: number, fmt: (v: number) => string) =>
  fmt === formatarMoeda && v >= 1e6 ? `R$ ${(v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi` : fmt(v);
const moedaCentavos = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function Variacao({ de, para }: { de: number; para: number }): React.JSX.Element {
  if (!de) return <span className="texto-discreto">—</span>;
  const p = (para / de - 1) * 100;
  return (
    <span className={p >= 0 ? 'variacao variacao--alta' : 'variacao variacao--baixa'}>
      {p >= 0 ? '▲ +' : '▼ '}
      {p.toFixed(1).replace('.', ',')}%
    </span>
  );
}

export default function DashboardComparativo(): React.JSX.Element {
  const [ciclo, setCiclo] = useState('');
  /** Mês dos cards (usuário, 12/11/2026: "além do ciclo, a opção por meses do ano"); vazio = ciclo inteiro. */
  const [mes, setMes] = useState('');
  /** Ramo (usuário, 12/11/2026: "tenho que ter um outro tipo de filtro para ramos"); vazio = todos. */
  const [ramo, setRamo] = useState('');
  /** Grupo de produção (usuário, 24/11/2026: "devemos ter outro filtro por grupo de produção"); vazio = todos. */
  const [grupo, setGrupo] = useState('');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const qs = new URLSearchParams();
    if (ciclo) qs.set('ciclo', ciclo);
    if (mes) qs.set('mes', mes);
    if (ramo) qs.set('ramo', ramo);
    if (grupo) qs.set('grupo', grupo);
    api<Resposta>(`/api/dashboard/comparativo${qs.size ? `?${qs}` : ''}`)
      .then((r) => {
        if (cancelado) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [ciclo, mes, ramo, grupo]);

  const a = dados?.atual;
  const b = dados?.anterior;
  const anoAtual = dados ? String(dados.ciclo) : '';
  const anoAnterior = dados ? String(dados.ciclo - 1) : '';
  // Textos explicativos só no "?" dos cards (usuário, 24/11/2026: rodapé e subtítulo "ficou muito ruim").
  const fora = (a?.comissaoFora.apolices ?? 0) + (b?.comissaoFora.apolices ?? 0);
  const avisoFora =
    a && b
      ? `Comissão prevista = comissão total das vendas do período, pelo % do extrato de cada seguradora (o Quiver não entra mais) + prêmio líquido × taxa da mesma seguradora e ramo para as apólices ainda sem comissão. Seguradora sem extrato importado ainda não entra${fora ? ` (${formatarInteiro(fora)} lançamentos fora)` : ''}. Pelo extrato: ${formatarMoeda(a.comissaoLancada)}.`
      : '';
  const rec = dados?.recebida;
  const avisoRecebida = rec
    ? `Comissão recebida = o que entrou no período, pela data do crédito, dos extratos das seguradoras já importados (o Quiver não entra mais${
        dados?.grupo ? '; com grupo filtrado, só as parcelas cuja apólice é do grupo' : ''
      })${rec.ultimoRecebimento ? `, até ${rec.ultimoRecebimento.split('-').reverse().join('/')}` : ''}.`
    : '';
  const avisoAReceber = dados?.pendentes.carregadas
    ? `Comissão a receber = o que era para entrar no período: a recebida + as parcelas pendentes no Quiver com previsão de pagamento nele (pendentes de ${dados.pendentes.importadoEm?.split('-').reverse().join('/') ?? '—'}).`
    : 'Comissão a receber = a recebida + as parcelas pendentes previstas para o período. Falta carregar o relatório de comissões pendentes do Quiver (RptComissaoPend): por enquanto é igual à recebida.';
  const temAnterior = !!dados?.temAnterior;
  const nomeRamo = dados?.ramo ? (dados.ramos.find((r) => r.id === dados.ramo)?.nome ?? '') : '';

  const linhas: [string, 'propostas' | 'segurados' | 'premioTotal' | 'premioLiquido' | 'comissao' | 'comissaoAReceber' | 'comissaoRecebida', (v: number) => string][] = [
    ['Propostas efetivadas', 'propostas', formatarInteiro],
    // Segurados voltou a ser card (usuário, 24/11/2026: não gostou dele na linha dos filtros).
    ['Segurados (clientes)', 'segurados', formatarInteiro],
    ['Prêmio total', 'premioTotal', formatarMoeda],
    ['Prêmio líquido', 'premioLiquido', formatarMoeda],
    // Comissão PREVISTA (era "estimada"; usuário, 24/11/2026): comissão TOTAL das vendas do período
    // (no desenho: João R$ 1.000 + Ricardo R$ 900 = R$ 1.900).
    ['Comissão prevista', 'comissao', formatarMoeda],
    // A RECEBER (usuário, 24/11/2026): o que era para entrar no período (no desenho: R$ 100 + R$ 90 = R$ 190).
    [dados?.mes ? 'Comissão a receber no mês' : 'Comissão a receber no ciclo', 'comissaoAReceber', formatarMoeda],
    // No lugar do custo médio Auto (usuário, 24/11/2026), que foi para a linha do ciclo.
    ['Comissão recebida', 'comissaoRecebida', formatarMoeda],
  ];
  // Custo médio Auto na linha dos filtros (usuário, 24/11/2026: "deve ficar na mesma linha do ciclo");
  // com um ramo filtrado, vira o prêmio médio daquele ramo.
  const medio = nomeRamo
    ? { nome: `Prêmio médio ${nomeRamo}`, campo: 'premioMedio' as const }
    : { nome: 'Custo médio Auto', campo: 'autoMedio' as const };

  // Eixo com os 12 meses do ciclo (dez–nov): o anterior vem completo; o atual para onde acabam os dados.
  const rotulosX = (dados?.mensal.anterior ?? []).map((m) => MESES[Number(m.mes.slice(5, 7)) - 1]!);
  /**
   * Meses do ciclo atual com dado para o campo. O mês em andamento (ex.: nov/2026 até o dia 12) fica fora
   * dos gráficos — eles comparam meses inteiros; ele aparece nos cards (até o mesmo dia nos dois anos).
   * A recebida vai só até o último recebimento importado.
   */
  const mesesAtual = (campo: 'propostas' | 'premioLiquido' | 'comissaoRecebida') => {
    const emAndamento = dados?.ateDia?.slice(0, 7);
    const todos = (dados?.mensal.atual ?? []).filter((m) => m.mes !== emAndamento);
    const ult = dados?.recebida.ultimoRecebimento?.slice(0, 7);
    return campo === 'comissaoRecebida' && ult ? todos.filter((m) => m.mes <= ult) : todos;
  };
  // A linha do ciclo anterior saiu (24/11/2026, "Tirar a linha de 2025") quando a comissão de 2024/2025
  // estava zerada; com o ciclo restaurado ela voltou (usuário: "não está aparecendo as informações de
  // 2024/2025"). Sem ciclo anterior no banco, só a linha do atual.
  const series = (campo: 'propostas' | 'premioLiquido' | 'comissaoRecebida') =>
    dados
      ? [
          ...(temAnterior
            ? [
                {
                  nome: anoAnterior,
                  cor: 'var(--serie-2)',
                  valores: dados.mensal.anterior.map((m) => m[campo]),
                  rotulos: dados.mensal.anterior.map((m) => mesAno(m.mes)),
                },
              ]
            : []),
          {
            nome: anoAtual,
            cor: 'var(--serie-1)',
            destaque: true,
            // Recebida: a linha para no último mês com recebimento importado (senão cai a zero no mês seguinte).
            valores: mesesAtual(campo).map((m) => m[campo]),
            rotulos: mesesAtual(campo).map((m) => mesAno(m.mes)),
          },
        ]
      : [];

  const filtro = (
    <div className="filtro-periodo comparativo__filtro">
      {/* Custo médio Auto na linha do ciclo (usuário, 24/11/2026); com ramo filtrado, o prêmio médio do ramo. */}
      {a && (
        <span className="comparativo__medio" title={`${medio.nome}: prêmio total médio por apólice${temAnterior && b ? ` · ano passado ${moedaCentavos(b[medio.campo])}` : ''}`}>
          {medio.nome} <strong>{moedaCentavos(a[medio.campo])}</strong>
          {b && temAnterior && <Variacao de={b[medio.campo]} para={a[medio.campo]} />}
        </span>
      )}
      <label className="ver-por">
        Ciclo
        <select
          value={dados?.ciclo ?? ciclo}
          onChange={(e) => {
            setCiclo(e.target.value);
            setMes('');
          }}
          disabled={!dados}
        >
          {(dados?.ciclos ?? []).map((c) => (
            <option key={c} value={c}>
              {nomeCiclo(c)}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Mês
        <select value={dados?.mes ?? mes} onChange={(e) => setMes(e.target.value)} disabled={!dados}>
          <option value="">Ciclo inteiro</option>
          {(dados?.mensal.atual ?? []).map((m) => (
            <option key={m.mes} value={m.mes}>
              {MESES_NOMES[Number(m.mes.slice(5, 7)) - 1]}/{m.mes.slice(0, 4)}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Ramo
        <select value={dados?.ramo ?? ramo} onChange={(e) => setRamo(e.target.value)} disabled={!dados}>
          <option value="">Todos os ramos</option>
          {(dados?.ramos ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.nome}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Grupo
        <select value={dados?.grupo ?? grupo} onChange={(e) => setGrupo(e.target.value)} disabled={!dados}>
          <option value="">Todos os grupos</option>
          {(dados?.grupos ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.nome}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
  /** Posição do mês escolhido no eixo dos gráficos (destacado). */
  const indiceMes = dados?.mes ? dados.mensal.atual.findIndex((m) => m.mes === dados.mes) : -1;

  return (
    <div className="painel painel--tela painel--comparativo">
      {/* Sem subtítulo (usuário, 24/11/2026: tirar o "out/2026 contra out/2025" de baixo do título). */}
      <CabecalhoPainel titulo="Comparativo" acoes={filtro} />

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      {/* Layout (usuário, 12/11/2026: "separar os 3 gráficos, layout melhor que o desenho"):
          uma linha de cards com os indicadores (atual grande, anterior e variação embaixo) e,
          abaixo, os três gráficos lado a lado, cada um no seu cartão, ocupando o resto da tela. */}
      <div className="numeros numeros--compacto comparativo__numeros">
        {linhas.map(([nome, campo, fmt]) => (
          <div key={campo} className="numero" title={`${nome}: ${anoAtual} contra ${anoAnterior}`}>
            <span className="numero__rotulo">
              {nome}
              {campo === 'comissao' && avisoFora && <span title={avisoFora}> *</span>}
              {campo === 'comissaoAReceber' && <span title={avisoAReceber}> *</span>}
              {campo === 'comissaoRecebida' && avisoRecebida && <span title={avisoRecebida}> *</span>}
            </span>
            <strong className={`numero__valor${campo === 'propostas' ? '' : ' numero__valor--menor'}`}>
              {a ? fmt(a[campo]) : '—'}
            </strong>
            <span className="numero__nota comparativo__anterior">
              {/* "Ano passado" (usuário, 12/11/2026: não entendeu o "2025:") = mesmo período do ciclo anterior. */}
              {/* "Ano passado" numa linha e o valor + variação na outra (usuário, 24/11/2026: com 7 cards o
                  texto "Ano passado: R$ 24,40 mi" ficava cortado). */}
              {/* Sem ciclo anterior na tela (o 2025 saiu, usuário 24/11/2026): sem "Ano passado". */}
              {temAnterior && <span>Ano passado</span>}
              {b && temAnterior && (
                <span className="comparativo__anterior-valor" title={`Ano passado (mesmo período do ciclo anterior): ${fmt(b[campo])}`}>
                  {milhoes(b[campo], fmt)}
                  {a && <Variacao de={b[campo]} para={a[campo]} />}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="comparativo__graficos">
        {(
          [
            ['Propostas efetivadas', 'propostas', formatarInteiro, formatarInteiro],
            ['Prêmio líquido', 'premioLiquido', formatarMoeda, moedaCurta],
            // Gráfico de comissão = RECEBIDA, pelo mês do recebimento (usuário, 12/11/2026).
            ['Comissão recebida', 'comissaoRecebida', formatarMoeda, moedaCurta],
          ] as const
        ).map(([titulo, campo, fmt, fmtEixo]) => (
          <section key={campo} className="cartao comparativo__grafico">
            <header className="comparativo__cabecalho">
              <h2>{titulo} por mês</h2>
              <div className="comparativo__legenda">
                {temAnterior && (
                  <span>
                    <i style={{ background: 'var(--serie-2)' }} />
                    {anoAnterior}
                  </span>
                )}
                <span>
                  <i style={{ background: 'var(--serie-1)' }} />
                  {anoAtual}
                </span>
              </div>
            </header>
            <GraficoLinhas
              titulo={`${titulo} por mês`}
              mostrarTitulo={false}
              rotulosX={rotulosX}
              series={series(campo)}
              formatar={fmt}
              formatarEixo={fmtEixo}
              marcar={indiceMes >= 0 ? indiceMes : undefined}
            />
          </section>
        ))}
      </div>
      {/* Rodapé explicativo removido (usuário, 24/11/2026: "ficou muito ruim, remova aquele texto"):
          as explicações ficam no * dos cards de comissão. */}
    </div>
  );
}
