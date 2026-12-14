'use client';

import { useEffect, useState } from 'react';

import { GraficoLinhas } from '@/components/GraficoLinhas';
import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import {
  formatarInteiro,
  formatarMoeda,
  MESES_CURTOS,
  formatarData,
  formatarMoedaCentavos,
  mesAnoCurto,
  NOMES_MES,
  nomeCiclo,
  porcento,
  emOrdemAlfabetica,
} from '@/lib/formatos';

/**
 * Dashboard COMPARATIVO (usuário, 12/11/2026, a partir do desenho do chefe; desde 09/12/2026 por MÊS e ANO do calendário, não mais ciclo): um ciclo da corretora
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
  comissaoBonus: number;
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
  /** Ano do filtro e os anos do seletor (09/12/2026: mês e ano no lugar do ciclo). */
  ano: number;
  anos: number[];
  /** Ciclo dez–nov escolhido (null = mês/ano) e os ciclos do seletor (09/12/2026). */
  ciclo: number | null;
  ciclos: number[];
  /** false = o gráfico de comissão recebida não mostra o período anterior (antes de dez/2025). */
  recebidaAnterior: boolean;
  /** Ramos com produção nos dois ciclos (filtro Ramo) e o filtrado (null = todos). */
  ramos: { id: number; nome: string }[];
  ramo: number | null;
  /** Grupos de produção (filtro Grupo) e o filtrado (null = todos). */
  grupos: { id: number; nome: string }[];
  grupo: number | null;
  /** Seguradoras (filtro Seguradora, 10/12/2026) e a filtrada (null = todas). */
  seguradoras: { id: number; nome: string }[];
  seguradora: number | null;
  meses: { de: string; ate: string; quantidade: number };
  /** Mês em andamento: os cards vão até este dia ("AAAA-MM-DD") nos dois anos; null = meses inteiros. */
  ateDia: string | null;
  /** false = o ciclo anterior não está no banco (nada a comparar). */
  temAnterior: boolean;
  /** Mês dos cards ("AAAA-MM") ou null = ano inteiro. */
  mes: string | null;
  atual: Resumo;
  anterior: Resumo;
  mensal: { atual: Mes[]; anterior: Mes[] };
  /** Comissão recebida: parcelas fora do gráfico (valor errado) e o último recebimento importado. */
  recebida: { fora: { parcelas: number; valor: number; semBaixa: number }; ultimoRecebimento: string | null };
  /** Relatório de comissões pendentes do Quiver: sem ele a "a receber" só tem as parcelas já recebidas. */
  pendentes: { carregadas: boolean; importadoEm: string | null };
}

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

function Variacao({ de, para }: { de: number; para: number }): React.JSX.Element {
  if (!de) return <span className="texto-discreto">—</span>;
  const p = (para / de - 1) * 100;
  return (
    <span className={p >= 0 ? 'variacao variacao--alta' : 'variacao variacao--baixa'}>
      {p >= 0 ? '▲ +' : '▼ '}
      {porcento(p)}
    </span>
  );
}

export default function DashboardComparativo(): React.JSX.Element {
  /** Período (usuário, 09/12/2026: Mês e Ano como na Produção): "AAAA" = ano inteiro, "AAAA-MM" = o mês; vazio = o último mês. */
  const [periodo, setPeriodo] = useState('');
  /** Grupo de produção (usuário, 24/11/2026: "devemos ter outro filtro por grupo de produção"); vazio = todos. */
  const [grupo, setGrupo] = useState('');
  /** Seguradora (usuário, 10/12/2026); vazio = todas. */
  const [seguradora, setSeguradora] = useState('');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const qs = new URLSearchParams();
    if (periodo) qs.set('periodo', periodo);
    if (grupo) qs.set('grupo', grupo);
    if (seguradora) qs.set('seguradora', seguradora);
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
  }, [periodo, grupo, seguradora]);

  const a = dados?.atual;
  const b = dados?.anterior;
  const anoAtual = dados ? String(dados.ano) : '';
  const anoAnterior = dados ? String(dados.ano - 1) : '';
  /** Mês ("MM") e ano do filtro como a tela está mostrando. */
  const cicloSel = dados?.ciclo ?? null;
  const mesSel = cicloSel !== null ? '-' : dados?.mes ? dados.mes.slice(5, 7) : '';
  const anoSel = cicloSel !== null ? '-' : anoAtual || periodo.slice(0, 4);
  /** Ano para montar o período ao trocar o mês com um ciclo escolhido: o do fim do ciclo. */
  const anoBase = anoAtual || periodo.replace(/^c/, '').slice(0, 4);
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
      })${rec.ultimoRecebimento ? `, até ${formatarData(rec.ultimoRecebimento)}` : ''}.`
    : '';
  const avisoBonus = 'Bônus de comissão = campanhas e bônus pagos pelas seguradoras no período, que não são de uma apólice (Tokio "Ganhe mais" e campanha, Yelum comissão adicional, Allianz sem detalhamento, Santander adicional e o bônus da Sancor informado por e-mail). Já está somado na comissão recebida.';
  const temAnterior = !!dados?.temAnterior;
  const nomeRamo = dados?.ramo ? (dados.ramos.find((r) => r.id === dados.ramo)?.nome ?? '') : '';

  const linhas: [
    string,
    'propostas' | 'segurados' | 'premioTotal' | 'premioLiquido' | 'comissao' | 'comissaoRecebida' | 'comissaoBonus',
    (v: number) => string,
  ][] = [
    ['Propostas efetivadas', 'propostas', formatarInteiro],
    // Segurados voltou a ser card (usuário, 24/11/2026: não gostou dele na linha dos filtros).
    ['Segurados (clientes)', 'segurados', formatarInteiro],
    ['Prêmio total', 'premioTotal', formatarMoeda],
    ['Prêmio líquido', 'premioLiquido', formatarMoeda],
    // Comissão PREVISTA (era "estimada"; usuário, 24/11/2026): comissão TOTAL das vendas do período
    // (no desenho: João R$ 1.000 + Ricardo R$ 900 = R$ 1.900).
    ['Comissão prevista', 'comissao', formatarMoeda],
    // No lugar do custo médio Auto (usuário, 24/11/2026), que foi para a linha do ciclo.
    ['Comissão recebida', 'comissaoRecebida', formatarMoeda],
    // No lugar do "Comissão a receber no mês" (usuário, 10/12/2026), o último da fila: bônus não é de apólice.
    ['Bônus de comissão', 'comissaoBonus', formatarMoeda],
  ];
  // Custo médio Auto na linha dos filtros (usuário, 24/11/2026: "deve ficar na mesma linha do ciclo");
  // com um ramo filtrado, vira o prêmio médio daquele ramo.
  const medio = nomeRamo ? { nome: `Prêmio médio ${nomeRamo}`, campo: 'premioMedio' as const } : { nome: 'Custo médio Auto', campo: 'autoMedio' as const };

  // Eixo com os 12 meses do ano (jan–dez; até 08/12/2026 era o ciclo dez–nov): o anterior vem completo; o atual para onde acabam os dados.
  const rotulosX = (dados?.mensal.anterior ?? []).map((m) => MESES_CURTOS[Number(m.mes.slice(5, 7)) - 1]!);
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
          ...(temAnterior && (campo !== 'comissaoRecebida' || dados.recebidaAnterior)
            ? [
                {
                  nome: anoAnterior,
                  cor: 'var(--serie-2)',
                  valores: dados.mensal.anterior.map((m) => m[campo]),
                  rotulos: dados.mensal.anterior.map((m) => mesAnoCurto(m.mes)),
                },
              ]
            : []),
          {
            nome: anoAtual,
            cor: 'var(--serie-1)',
            destaque: true,
            // Recebida: a linha para no último mês com recebimento importado (senão cai a zero no mês seguinte).
            valores: mesesAtual(campo).map((m) => m[campo]),
            rotulos: mesesAtual(campo).map((m) => mesAnoCurto(m.mes)),
          },
        ]
      : [];

  const filtro = (
    <div className="filtro-periodo comparativo__filtro">
      {/* Custo médio Auto na linha do ciclo (usuário, 24/11/2026); com ramo filtrado, o prêmio médio do ramo. */}
      {a && (
        <span
          className="comparativo__medio"
          title={`${medio.nome}: prêmio total médio por apólice${temAnterior && b ? ` · ano passado ${formatarMoedaCentavos(b[medio.campo])}` : ''}`}
        >
          <span className="comparativo__medio-rotulo">{medio.nome}</span>
          <strong>{formatarMoedaCentavos(a[medio.campo])}</strong>
          {b && temAnterior && <Variacao de={b[medio.campo]} para={a[medio.campo]} />}
        </span>
      )}
      <label className="ver-por">
        Mês
        <select value={mesSel} onChange={(e) => setPeriodo(e.target.value ? `${anoBase}-${e.target.value}` : anoBase)} disabled={!dados}>
          {cicloSel !== null && (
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
        <select value={anoSel} onChange={(e) => setPeriodo(mesSel && mesSel !== '-' ? `${e.target.value}-${mesSel}` : e.target.value)} disabled={!dados}>
          {cicloSel !== null && (
            <option value="-" disabled>
              —
            </option>
          )}
          {(dados?.anos ?? [anoBase]).map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
      {/* ciclo da corretora dez–nov (usuário, 09/12/2026: "acho interessante colocar o ciclo"); escolher limpa mês/ano. */}
      <label className="ver-por">
        Período
        <select value={cicloSel !== null ? `c${cicloSel}` : ''} onChange={(e) => setPeriodo(e.target.value || anoBase)} disabled={!dados}>
          <option value="">—</option>
          {(dados?.ciclos ?? []).map((c) => (
            <option key={c} value={`c${c}`}>
              Ciclo {nomeCiclo(c)}
            </option>
          ))}
        </select>
      </label>
      {/* Filtro de Ramo saiu (usuário, 09/12/2026: "pode tirar os ramos"). */}
      <label className="ver-por">
        Grupo
        <select value={dados?.grupo ?? grupo} onChange={(e) => setGrupo(e.target.value)} disabled={!dados}>
          <option value="">Todos os grupos</option>
          {emOrdemAlfabetica(dados?.grupos ?? [], (g) => g.nome).map((g) => (
            <option key={g.id} value={g.id}>
              {g.nome}
            </option>
          ))}
        </select>
      </label>
      <label className="ver-por">
        Seguradora
        <select value={dados?.seguradora ?? seguradora} onChange={(e) => setSeguradora(e.target.value)} disabled={!dados}>
          <option value="">Todas as seguradoras</option>
          {emOrdemAlfabetica(dados?.seguradoras ?? [], (x) => x.nome).map((x) => (
            <option key={x.id} value={x.id}>
              {x.nome}
            </option>
          ))}
        </select>
      </label>
      {/* Excel do que está na tela, com os mesmos filtros (usuário, 30/11/2026: "botão de download que faça sair o
          relatório do mesmo jeito que está na dashboard"). */}
      <a
        className={`botao botao--discreto${!dados ? ' botao--inativo' : ''}`}
        href={`/api/dashboard/comparativo/excel?${new URLSearchParams(
          Object.entries({
            periodo: dados ? (dados.mes ?? (dados.ciclo ? `c${dados.ciclo}` : String(dados.ano))) : periodo,
            grupo: String(dados?.grupo ?? grupo),
            seguradora: String(dados?.seguradora ?? seguradora),
          }).filter(([, v]) => v && v !== 'null'),
        )}`}
        download
        aria-disabled={!dados}
        title="Baixar em Excel o que está na tela (cards e mês a mês), com os filtros escolhidos"
      >
        Excel
      </a>
    </div>
  );
  /** Posição do mês escolhido no eixo dos gráficos (destacado). */
  const indiceMes = dados?.mes ? dados.mensal.atual.findIndex((m) => m.mes === dados.mes) : -1;

  return (
    <div className="painel painel--tela painel--comparativo">
      {/* Sem subtítulo (usuário, 24/11/2026: tirar o "out/2026 contra out/2025" de baixo do título). */}
      <CabecalhoPainel titulo="Comissões" acoes={filtro} />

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
              {campo === 'comissaoBonus' && <span title={avisoBonus}> *</span>}
              {campo === 'comissaoRecebida' && avisoRecebida && <span title={avisoRecebida}> *</span>}
            </span>
            <strong className={`numero__valor${campo === 'propostas' ? '' : ' numero__valor--menor'}`}>{a ? fmt(a[campo]) : '—'}</strong>
            <span className="numero__nota comparativo__anterior">
              {/* "Ano passado" (usuário, 12/11/2026: não entendeu o "2025:") = mesmo período do ciclo anterior. */}
              {/* "Ano passado" numa linha e o valor + variação na outra (usuário, 24/11/2026: com 7 cards o
                  texto "Ano passado: R$ 24,40 mi" ficava cortado). */}
              {/* Sem ciclo anterior na tela (o 2025 saiu, usuário 24/11/2026): sem "Ano passado". */}
              {temAnterior && <span>Ano passado</span>}
              {b && temAnterior && (
                <span className="comparativo__anterior-valor" title={`Ano passado (mesmo período do ano anterior): ${fmt(b[campo])}`}>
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
