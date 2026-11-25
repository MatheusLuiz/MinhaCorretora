'use client';

import { Fragment, useEffect, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';

/**
 * Valores da cotação (usuário, 09/11/2026 — refeito na mesma data: "o layout
 * dessa parte de cotação não está bom").
 *
 * À esquerda, o resumo conforme o ramo/tipo:
 *  - Renovação: a apólice atual (seguradora, vencimento, prêmio, produtor);
 *  - Ramo com veículo (Auto): o veículo e o perfil preenchidos;
 *  - Produtores: quem produz e a % de cada um na comissão (soma 100%).
 * À direita, as seguradoras: comissão % escolhida no cálculo, prêmio líquido,
 * prêmio total, franquia (Auto) ou importância segurada (demais ramos),
 * comissão em R$, situação e observação. No topo, SEMPRE as 3 melhores
 * (menor prêmio total entre as cotadas); na renovação, comparadas ao atual.
 * A divisão da comissão entre os produtores segue a linha em foco (de
 * início, a 1ª colocada).
 */

type Status = 'Pendente' | 'Cotada' | 'Recusada';

interface SeguradoraApi {
  seguradoraId: number;
  nome: string;
  premio: number | null;
  premioLiquido: number | null;
  /** comissão do negócio % */
  comissao: number | null;
  /** % do co-corretor (sai da comissão do negócio) */
  cocorretor: number | null;
  agenciamento: number | null;
  parcelas: number | null;
  formaRecebimentoId: number | null;
  franquia: number | null;
  importanciaSegurada: number | null;
  status: Status;
  observacao: string;
  atual: boolean;
  /** integração com a API da seguradora (null = sem integração) — 24/11/2026 */
  api?: ApiSeguradora | null;
}

interface OfertaApi {
  codigo: string;
  nome: string;
  premioTotal: number | null;
  premioLiquido: number | null;
  franquia: number | null;
  parcelasMax: number | null;
}

interface ApiSeguradora {
  /** ligada, com URL e credenciais: dá para calcular */
  pronta: boolean;
  /** por que não está pronta */
  motivo: string | null;
  ultimo: {
    situacao: 'cotada' | 'recusada' | 'erro';
    mensagem: string | null;
    protocolo: string | null;
    ofertas: OfertaApi[];
    escolhida: string | null;
    dataHora: string;
  } | null;
}

interface ResultadoCalculo {
  seguradoraId: number;
  seguradora: string;
  situacao: 'cotada' | 'recusada' | 'erro';
  mensagem: string | null;
}

interface Produtor {
  chave: string;
  nome: string;
  percentual: number;
}

interface Cotacao {
  id: number;
  data: string;
  status: string;
  cliente: { id: number; nome: string };
  ramo: { id: number; nome: string; dados_veiculo: boolean };
  tipo: string;
  responsavel: string;
  /** Observações da cotação (ao lado da classificação) */
  observacao: string;
  renovacao: {
    numero: string | null;
    seguradora: string;
    fimVigencia: string;
    diasParaVencer: number;
    premioLiquido: number | null;
    premioTotal: number | null;
    produtor: string | null;
    grupo: string;
    canal: string | null;
  } | null;
  veiculo: {
    placa: string | null;
    descricao: string | null;
    ano: string | null;
    fipe: number | null;
    zeroKm: boolean;
    cepPernoite: string | null;
    uso: string;
  } | null;
  /** Grupo de origem do cliente */
  grupoCliente: string;
  canal: CanalEscolhido | null;
  canalSugerido: CanalEscolhido | null;
  /** exige = o local que o canal pede (loja ou PA da Credi); locais = as opções desse local */
  opcoesCanais: { id: number; nome: string; exige: 'loja' | 'pa' | null; locais: { id: number; nome: string }[] }[];
  produtores: Produtor[];
  produtoresSugeridos: Produtor[];
  /** o perfil pode trocar os produtores; senão ficam travados (11/11/2026) */
  podeEscolherProdutor: boolean;
  opcoesProdutores: { chave: string; nome: string; detalhe: string }[];
  seguradoras: SeguradoraApi[];
  melhores: number[];
  disponiveis: { id: number; nome: string }[];
  formasRecebimento: { id: number; nome: string }[];
}

interface Linha {
  seguradoraId: number;
  nome: string;
  atual: boolean;
  comissao: string;
  premioLiquido: string;
  premio: string;
  extra: string;
  /** parcelas do prêmio (1 = à vista) */
  parcelas: string;
  cocorretor: string;
  agenciamento: string;
  /** id em texto ('' = nenhuma) */
  formaRecebimentoId: string;
  status: Status;
  observacao: string;
}

interface CanalEscolhido {
  canalId: number;
  /** loja (canal que pede loja) ou PA da Credi (canal que pede PA) */
  localId: number | null;
}

/** Canal na tela (ids em texto, como nos selects). */
interface LinhaCanal {
  canalId: string;
  localId: string;
}

const paraCanal = (c: Cotacao): LinhaCanal => {
  const k = c.canal ?? c.canalSugerido;
  return { canalId: k ? String(k.canalId) : '', localId: k?.localId ? String(k.localId) : '' };
};

interface LinhaProdutor {
  chave: string;
  percentual: string;
}

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const decimal = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const pct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const data = (iso: string) => iso.split('-').reverse().join('/');

/** Cotação aberta: valores ainda podem mudar. "Em andamento" aparece como "Em cotação". */
const ABERTA = (status: string) => status === 'Em andamento' || status === 'Aguardando retorno';
const rotuloStatus = (status: string) => (status === 'Em andamento' ? 'Em cotação' : status);
const USO: Record<string, string> = {
  particular: 'Particular',
  aplicativo: 'Aplicativo',
  comercial: 'Comercial',
};

/** "1.234,56" / "3.000" / "1234.56" / "1234" -> número; vazio -> null; inválido -> NaN */
function lerValor(texto: string): number | null {
  const t = texto.replace(/[R$%\s]/g, '');
  if (!t) return null;
  // Com vírgula, ou só pontos de milhar ("3.000", "1.250.000"): padrão brasileiro.
  const normal = t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
  return /^\d+(\.\d{1,2})?$/.test(normal) ? Number(normal) : NaN;
}
const valido = (v: number | null): v is number => typeof v === 'number' && !Number.isNaN(v);
const fmt = (v: number | null, f: Intl.NumberFormat = decimal) => (v === null ? '' : f.format(v));

/** Linha da tela. A comissão é a que o produtor declara na cotação (não há comissão fixa por seguradora). */
function paraLinha(s: SeguradoraApi, c: Cotacao): Linha {
  const forma = s.formaRecebimentoId;
  return {
    seguradoraId: s.seguradoraId,
    nome: s.nome,
    atual: s.atual,
    comissao: fmt(s.comissao, pct),
    premioLiquido: fmt(s.premioLiquido),
    premio: fmt(s.premio),
    extra: fmt(c.ramo.dados_veiculo ? s.franquia : s.importanciaSegurada),
    parcelas: s.parcelas === null ? '' : String(s.parcelas),
    cocorretor: fmt(s.cocorretor, pct),
    agenciamento: fmt(s.agenciamento, pct),
    formaRecebimentoId: forma === null ? '' : String(forma),
    status: s.status,
    observacao: s.observacao,
  };
}

const paraLinhas = (c: Cotacao): Linha[] => c.seguradoras.map((s) => paraLinha(s, c));

/** Parcelas: vazio -> null; 1 a 48 -> número; outro -> NaN */
function lerParcelas(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 48 ? n : NaN;
}

const paraProdutores = (c: Cotacao): LinhaProdutor[] =>
  (c.produtores.length ? c.produtores : c.produtoresSugeridos).map((p) => ({
    chave: p.chave,
    percentual: pct.format(p.percentual),
  }));

/** Comissão da corretora %: comissão do negócio − co-corretor. */
function comissaoCorretora(l: Linha): number | null {
  const c = lerValor(l.comissao);
  const co = lerValor(l.cocorretor);
  if (!valido(c)) return null;
  return Math.round((c - (valido(co) ? co : 0)) * 100) / 100;
}

/** Comissão da corretora em R$: prêmio líquido × (comissão − co-corretor) %. */
function comissaoReais(l: Linha): number | null {
  const liq = lerValor(l.premioLiquido);
  const c = comissaoCorretora(l);
  return valido(liq) && c !== null ? Math.round(liq * c) / 100 : null;
}

/** As 3 melhores do que está NA TELA (antes de salvar também). */
function ranking(linhas: Linha[]) {
  return linhas
    .map((l) => ({ ...l, valor: lerValor(l.premio) }))
    .filter((l): l is Linha & { valor: number } => l.status !== 'Recusada' && valido(l.valor))
    .sort((a, b) => a.valor - b.valor || a.nome.localeCompare(b.nome))
    .slice(0, 3);
}

/** Diferença para o prêmio atual (renovação), em %: negativo = mais barato. */
function variacao(valor: number, atual: number | null | undefined) {
  if (!atual) return null;
  const d = ((valor - atual) / atual) * 100;
  return {
    texto: `${d > 0 ? '+' : ''}${pct.format(Math.round(d * 10) / 10)}% vs atual`,
    classe: d > 0.05 ? 'mais' : d < -0.05 ? 'menos' : 'igual',
  };
}

export function ValoresCotacao({
  ids,
  aviso,
  aoConcluir,
  rotuloConcluir = 'Concluir',
  salvarAoConcluir = false,
  aoEditarVeiculo,
  versaoVeiculo = 0,
}: {
  ids: number[];
  aviso?: React.ReactNode;
  aoConcluir: () => void;
  rotuloConcluir?: string;
  /** Finalizar (cotação nova, 11/11/2026): salva os valores antes de concluir; com erro, não sai. */
  salvarAoConcluir?: boolean;
  /** Ramo com veículo: abre a aba "Veículo e perfil" desta cotação. */
  aoEditarVeiculo?: (cotacaoId: number) => void;
  /** Muda quando o veículo é salvo na outra aba: recarrega só o resumo do veículo. */
  versaoVeiculo?: number;
}): React.JSX.Element {
  const [cotacoes, setCotacoes] = useState<Cotacao[] | null>(null);
  const [linhas, setLinhas] = useState<Record<number, Linha[]>>({});
  /** Observações da cotação, por cotação. */
  const [obs, setObs] = useState<Record<number, string>>({});
  /** Canal de venda e unidade, por cotação. */
  const [canais, setCanais] = useState<Record<number, LinhaCanal>>({});
  const [produtores, setProdutores] = useState<Record<number, LinhaProdutor[]>>({});
  const [foco, setFoco] = useState<Record<number, number>>({});
  /** Linhas com o detalhe da comissão aberto ("cotação-seguradora"). */
  const [detalhes, setDetalhes] = useState<Record<string, boolean>>({});
  const [adicionar, setAdicionar] = useState<Record<number, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  /** cotação sendo calculada pela API das seguradoras */
  const [calculando, setCalculando] = useState<number | null>(null);
  const chave = ids.join(',');

  useEffect(() => {
    let cancelado = false;
    Promise.all(chave.split(',').map((i) => api<Cotacao>(`/api/cotacoes/${i}`)))
      .then((cs) => {
        if (cancelado) return;
        setCotacoes(cs);
        setLinhas(Object.fromEntries(cs.map((c) => [c.id, paraLinhas(c)])));
        setProdutores(Object.fromEntries(cs.map((c) => [c.id, paraProdutores(c)])));
        setObs(Object.fromEntries(cs.map((c) => [c.id, c.observacao ?? ''])));
        setCanais(Object.fromEntries(cs.map((c) => [c.id, paraCanal(c)])));
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [chave]);

  // Veículo salvo na outra aba: atualiza só o resumo (sem perder o que foi digitado aqui).
  useEffect(() => {
    if (!versaoVeiculo) return;
    let cancelado = false;
    Promise.all(chave.split(',').map((i) => api<Cotacao>(`/api/cotacoes/${i}`)))
      .then(
        (cs) =>
          !cancelado &&
          setCotacoes(
            (atuais) =>
              atuais?.map((c) => ({
                ...c,
                veiculo: cs.find((n) => n.id === c.id)?.veiculo ?? c.veiculo,
              })) ?? null,
          ),
      )
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [versaoVeiculo, chave]);

  function limparAvisos() {
    setOk(null);
    setErro(null);
  }

  function alterar(cotacaoId: number, seguradoraId: number, parcial: Partial<Linha>) {
    limparAvisos();
    setLinhas((m) => ({
      ...m,
      [cotacaoId]: m[cotacaoId]!.map((l) => {
        if (l.seguradoraId !== seguradoraId) return l;
        const nova = { ...l, ...parcial };
        // Digitou o prêmio numa pendente: vira cotada. Apagou o prêmio de uma cotada: volta a pendente.
        if (parcial.premio !== undefined) {
          if (nova.premio.trim() && nova.status === 'Pendente') nova.status = 'Cotada';
          if (!nova.premio.trim() && nova.status === 'Cotada') nova.status = 'Pendente';
        }
        return nova;
      }),
    }));
  }

  /** Ao sair do campo: formata no padrão brasileiro. */
  function formatar(cotacaoId: number, l: Linha, campo: 'comissao' | 'premioLiquido' | 'premio' | 'extra' | 'cocorretor' | 'agenciamento') {
    const v = lerValor(l[campo]);
    if (valido(v))
      alterar(cotacaoId, l.seguradoraId, {
        [campo]: (campo === 'comissao' || campo === 'cocorretor' || campo === 'agenciamento' ? pct : decimal).format(v),
      });
  }

  function incluirSeguradora(c: Cotacao) {
    const sid = Number(adicionar[c.id]);
    const s = c.disponiveis.find((d) => d.id === sid);
    if (!s) return;
    const nova = paraLinha(
      { seguradoraId: s.id, nome: s.nome, premio: null, premioLiquido: null, comissao: null, cocorretor: null, agenciamento: null, parcelas: null, formaRecebimentoId: null, franquia: null, importanciaSegurada: null, status: 'Pendente', observacao: '', atual: false },
      c,
    );
    // Sem comissão configurada para a seguradora: a comissão costuma ser a mesma em todas,
    // então a nova vem com a da última linha preenchida.
    if (!nova.comissao) nova.comissao = [...(linhas[c.id] ?? [])].reverse().find((l) => l.comissao.trim())?.comissao ?? '';
    setLinhas((m) => ({ ...m, [c.id]: [...m[c.id]!, nova] }));
    setAdicionar((a) => ({ ...a, [c.id]: '' }));
  }

  function alterarProdutor(cotacaoId: number, i: number, parcial: Partial<LinhaProdutor>) {
    limparAvisos();
    setProdutores((m) => ({
      ...m,
      [cotacaoId]: m[cotacaoId]!.map((p, j) => (j === i ? { ...p, ...parcial } : p)),
    }));
  }

  function incluirProdutor(cotacaoId: number) {
    limparAvisos();
    setProdutores((m) => {
      const lista = m[cotacaoId] ?? [];
      const soma = lista.reduce((t, p) => t + (lerValor(p.percentual) || 0), 0);
      return {
        ...m,
        [cotacaoId]: [...lista, { chave: '', percentual: soma < 100 ? pct.format(100 - soma) : '' }],
      };
    });
  }

  function removerProdutor(cotacaoId: number, i: number) {
    limparAvisos();
    setProdutores((m) => ({
      ...m,
      [cotacaoId]: m[cotacaoId]!.filter((_, j) => j !== i),
    }));
  }

  /** Grava os valores; devolve se deu certo (o Finalizar só segue se salvou). */
  async function salvar(): Promise<boolean> {
    if (!cotacoes) return false;
    const falha = (m: string) => {
      setErro(m);
      return false;
    };
    limparAvisos();
    for (const c of cotacoes) {
      if (!ABERTA(c.status)) continue;
      const nomeExtra = c.ramo.dados_veiculo ? 'franquia' : 'importância segurada';
      for (const l of linhas[c.id] ?? []) {
        const campos: [string, string][] = [
          ['comissão %', l.comissao],
          ['prêmio líquido', l.premioLiquido],
          ['prêmio total', l.premio],
          [nomeExtra, l.extra],
          ['% do co-corretor', l.cocorretor],
          ['agenciamento %', l.agenciamento],
        ];
        for (const [nome, texto] of campos) {
          if (Number.isNaN(lerValor(texto))) return falha(`${c.ramo.nome} · ${l.nome}: ${nome} inválido "${texto}". Use, por exemplo, 1.234,56.`);
        }
        if ((lerValor(l.comissao) ?? 0) > 100) return falha(`${c.ramo.nome} · ${l.nome}: a comissão vai até 100%.`);
        if ((lerValor(l.cocorretor) ?? 0) > (lerValor(l.comissao) ?? 0)) return falha(`${c.ramo.nome} · ${l.nome}: a % do co-corretor não pode passar da comissão do negócio.`);
        if ((lerValor(l.agenciamento) ?? 0) > 1000) return falha(`${c.ramo.nome} · ${l.nome}: o agenciamento vai até 1000%.`);
        if (Number.isNaN(lerParcelas(l.parcelas))) return falha(`${c.ramo.nome} · ${l.nome}: parcelas vai de 1 (à vista) a 48.`);
        if (l.status === 'Cotada' && lerValor(l.premio) === null) return falha(`${c.ramo.nome} · ${l.nome}: informe o prêmio total ou mude a situação.`);
        const liq = lerValor(l.premioLiquido);
        const tot = lerValor(l.premio);
        if (valido(liq) && valido(tot) && liq > tot) return falha(`${c.ramo.nome} · ${l.nome}: o prêmio líquido não pode ser maior que o total.`);
      }
      const k = canais[c.id];
      const canal = c.opcoesCanais.find((o) => String(o.id) === k?.canalId);
      if (canal?.exige && !k?.localId) return falha(`${c.ramo.nome}: informe ${canal.exige === 'pa' ? 'o PA da Credi' : 'a loja'} do canal "${canal.nome}".`);
      const ps = produtores[c.id] ?? [];
      if (ps.some((p) => !p.chave)) return falha(`${c.ramo.nome}: escolha o produtor em todas as linhas (ou remova a linha vazia).`);
      if (ps.some((p) => !valido(lerValor(p.percentual)) || !lerValor(p.percentual))) return falha(`${c.ramo.nome}: informe a % de cada produtor.`);
      const soma = Math.round(ps.reduce((t, p) => t + (lerValor(p.percentual) ?? 0), 0) * 100) / 100;
      if (ps.length && soma !== 100) return falha(`${c.ramo.nome}: a soma das % dos produtores tem que dar 100% (está ${pct.format(soma)}%).`);
    }
    setSalvando(true);
    try {
      const novas: Cotacao[] = [];
      for (const c of cotacoes) {
        if (!ABERTA(c.status)) {
          novas.push(c);
          continue;
        }
        const itens = (linhas[c.id] ?? []).map((l) => ({
          seguradoraId: l.seguradoraId,
          comissao: lerValor(l.comissao),
          cocorretor: lerValor(l.cocorretor),
          agenciamento: lerValor(l.agenciamento),
          parcelas: lerParcelas(l.parcelas),
          formaRecebimentoId: l.formaRecebimentoId ? Number(l.formaRecebimentoId) : null,
          premioLiquido: lerValor(l.premioLiquido),
          premio: lerValor(l.premio),
          ...(c.ramo.dados_veiculo ? { franquia: lerValor(l.extra) } : { importanciaSegurada: lerValor(l.extra) }),
          status: l.status,
          observacao: l.observacao,
        }));
        const prods = (produtores[c.id] ?? []).map((p) => ({
          chave: p.chave,
          percentual: lerValor(p.percentual),
        }));
        novas.push(
          await api<Cotacao>(`/api/cotacoes/${c.id}/valores`, {
            metodo: 'PUT',
            corpo: {
              itens,
              produtores: prods,
              observacao: obs[c.id] ?? '',
              canal: canais[c.id]?.canalId ? { canalId: Number(canais[c.id]!.canalId), localId: canais[c.id]!.localId ? Number(canais[c.id]!.localId) : null } : null,
            },
          }),
        );
      }
      setCotacoes(novas);
      setLinhas(Object.fromEntries(novas.map((c) => [c.id, paraLinhas(c)])));
      setProdutores(Object.fromEntries(novas.map((c) => [c.id, paraProdutores(c)])));
      setObs(Object.fromEntries(novas.map((c) => [c.id, c.observacao ?? ''])));
      setCanais(Object.fromEntries(novas.map((c) => [c.id, paraCanal(c)])));
      setOk('Cotação salva.');
      return true;
    } catch (e) {
      setErro(mensagemDeErro(e));
      return false;
    } finally {
      setSalvando(false);
    }
  }

  /**
   * Calcula pela API das seguradoras integradas (24/11/2026). Salva antes: a comissão % de cada
   * seguradora vai no cálculo. O servidor grava prêmio, líquido e franquia da oferta escolhida.
   */
  async function calcular(c: Cotacao) {
    if (!(await salvar())) return;
    limparAvisos();
    setCalculando(c.id);
    try {
      const r = await api<{ resultados: ResultadoCalculo[]; cotacao: Cotacao }>(`/api/cotacoes/${c.id}/calcular`, { metodo: 'POST', corpo: {} });
      const nova = r.cotacao;
      setCotacoes((cs) => cs?.map((x) => (x.id === nova.id ? nova : x)) ?? null);
      setLinhas((m) => ({ ...m, [nova.id]: paraLinhas(nova) }));
      setProdutores((m) => ({ ...m, [nova.id]: paraProdutores(nova) }));
      const texto = (x: ResultadoCalculo) =>
        `${x.seguradora}: ${x.situacao === 'cotada' ? 'calculada' : x.situacao === 'recusada' ? 'recusou' : 'não calculou'}${x.mensagem ? ` (${x.mensagem})` : ''}`;
      const falhas = r.resultados.filter((x) => x.situacao === 'erro');
      if (falhas.length) setErro(r.resultados.map(texto).join(' · '));
      else setOk(r.resultados.map(texto).join(' · '));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCalculando(null);
    }
  }

  /** Leva uma oferta devolvida pela API para a linha (o usuário salva depois). */
  function usarOferta(c: Cotacao, seguradoraId: number, o: OfertaApi) {
    alterar(c.id, seguradoraId, {
      premio: fmt(o.premioTotal),
      premioLiquido: fmt(o.premioLiquido),
      ...(c.ramo.dados_veiculo && o.franquia !== null ? { extra: fmt(o.franquia) } : {}),
      status: o.premioTotal !== null ? 'Cotada' : 'Pendente',
      observacao: `${o.nome} (API)`,
    });
  }

  return (
    <div className="valores">
      <div className="valores__corpo">
        {aviso}
        {!cotacoes && !erro && <p className="texto-discreto">Carregando a cotação…</p>}
        {cotacoes?.map((c) => {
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

          return (
            <section key={c.id} className="cot" aria-labelledby={`cot-${c.id}`}>
              <header className="cot__cabecalho">
                <h3 id={`cot-${c.id}`}>
                  {c.ramo.nome} <span>· {c.tipo}</span>
                </h3>
                <small className="texto-discreto">
                  nº {c.id} · {data(c.data)} · {c.responsavel}
                </small>
                <span className={`cot__situacao cot__situacao--${travada ? 'travada' : 'aberta'}`}>{rotuloStatus(c.status)}</span>
              </header>

              <div className={`cot__grade${temResumo ? '' : ' cot__grade--sem-resumo'}`}>
                {temResumo && (
                  <aside className="cot__resumo" aria-label="Resumo da cotação">
                    {c.renovacao && (
                      <div className="cot__cartao">
                        <h4>Apólice atual</h4>
                        <strong className="cot__destaque">
                          {c.renovacao.seguradora}
                          {c.renovacao.numero && <small> nº {c.renovacao.numero}</small>}
                        </strong>
                        <p className={`cot__linha${c.renovacao.diasParaVencer <= 15 ? ' cot__urgente' : ''}`}>
                          <span>Vence</span> {data(c.renovacao.fimVigencia)}{' '}
                          <small>
                            {c.renovacao.diasParaVencer >= 0
                              ? `(em ${c.renovacao.diasParaVencer} dia${c.renovacao.diasParaVencer === 1 ? '' : 's'})`
                              : `(venceu há ${-c.renovacao.diasParaVencer} dias)`}
                          </small>
                        </p>
                        <p className="cot__linha">
                          <span>Prêmio</span> {c.renovacao.premioTotal !== null ? moeda.format(c.renovacao.premioTotal) : '—'}
                          {c.renovacao.premioLiquido !== null && <small> · líq. {moeda.format(c.renovacao.premioLiquido)}</small>}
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
                            <p className="cot__linha">{[c.veiculo.ano, c.veiculo.placa, c.veiculo.zeroKm ? '0 km' : null].filter(Boolean).join(' · ') || 'Ano e placa não informados'}</p>
                            <p className="cot__linha">
                              <span>FIPE</span> {c.veiculo.fipe !== null ? moeda.format(c.veiculo.fipe) : '—'}
                            </p>
                            <p className="cot__linha">
                              <span>Pernoite</span> {c.veiculo.cepPernoite ? c.veiculo.cepPernoite.replace(/^(\d{5})(\d{3})$/, '$1-$2') : '—'} <small>· {USO[c.veiculo.uso] ?? c.veiculo.uso}</small>
                            </p>
                          </>
                        ) : (
                          <p className="cot__vazio">Ainda sem os dados do veículo e do perfil.</p>
                        )}
                      </div>
                    )}
                  </aside>
                )}

                <div className="cot__principal">
                  <div className="cot__faixas">
                  {(() => {
                    // Canal de venda e o local que ele pede (loja / PA da Credi): a apólice herda da cotação.
                    const k = canais[c.id] ?? { canalId: '', localId: '' };
                    const canal = c.opcoesCanais.find((o) => String(o.id) === k.canalId);
                    return (
                      <div className="cot__faixa cot__faixa--canal" role="group" aria-label="Canal de venda">
                        <span className="cot__faixa-titulo">Canal</span>
                        <select
                          aria-label="Canal de venda"
                          className="cot__canal"
                          value={k.canalId}
                          disabled={travada}
                          onChange={(e) => {
                            limparAvisos();
                            setCanais((m) => ({ ...m, [c.id]: { canalId: e.target.value, localId: '' } }));
                          }}
                        >
                          <option value="">Escolha…</option>
                          {c.opcoesCanais.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.nome}
                            </option>
                          ))}
                        </select>
                        {canal?.exige && (
                          <select
                            aria-label={canal.exige === 'pa' ? 'PA da Credi' : 'Loja'}
                            className="cot__canal"
                            value={k.localId}
                            disabled={travada}
                            onChange={(e) => {
                              limparAvisos();
                              setCanais((m) => ({ ...m, [c.id]: { ...k, localId: e.target.value } }));
                            }}
                          >
                            <option value="">{canal.exige === 'pa' ? (canal.locais.length ? 'PA da Credi…' : 'Nenhum PA cadastrado') : 'Loja…'}</option>
                            {canal.locais.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.nome}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })()}
                  <div className="cot__faixa" role="group" aria-label="Produtores">
                    <span className="cot__faixa-titulo" title={c.podeEscolherProdutor ? undefined : 'O produtor é quem está operando o sistema (só perfis como Administrador, Gestão, Supervisor trocam)'}>
                      Produtores
                      {ps.length > 0 && <span className={`cot__soma${somaProd !== 100 ? ' cot__soma--erro' : ''}`}>{pct.format(somaProd)}%</span>}
                    </span>
                    {ps.length === 0 && <span className="cot__vazio">Nenhum. Inclua quem divide a comissão.</span>}
                    <ul className="cot__produtores">
                      {ps.map((p, i) => {
                        const perc = lerValor(p.percentual);
                        const parte = comissaoBase !== null && valido(perc) ? (comissaoBase * perc) / 100 : null;
                        return (
                          <li key={i}>
                            <select
                              aria-label={`Produtor ${i + 1}`}
                              value={p.chave}
                              disabled={travada || !c.podeEscolherProdutor}
                              onChange={(e) =>
                                alterarProdutor(c.id, i, {
                                  chave: e.target.value,
                                })
                              }
                            >
                              <option value="">Escolha…</option>
                              {[
                                ['Corretora', corretora],
                                ['Lojas', lojas],
                              ].map(([rotulo, opcoes]) =>
                                (opcoes as typeof corretora).length ? (
                                  <optgroup key={rotulo as string} label={rotulo as string}>
                                    {(opcoes as typeof corretora).map((o) => (
                                      <option key={o.chave} value={o.chave} disabled={usados.has(o.chave) && o.chave !== p.chave}>
                                        {o.nome}
                                      </option>
                                    ))}
                                  </optgroup>
                                ) : null,
                              )}
                            </select>
                            <span className="cot__perc">
                              <input
                                aria-label={`% do produtor ${i + 1}`}
                                inputMode="decimal"
                                value={p.percentual}
                                disabled={travada || !c.podeEscolherProdutor}
                                onChange={(e) =>
                                  alterarProdutor(c.id, i, {
                                    percentual: e.target.value,
                                  })
                                }
                              />
                              %
                            </span>
                            {parte !== null && <small className="cot__parte">{moeda.format(parte)}</small>}
                            {!travada && c.podeEscolherProdutor && (
                              <button type="button" className="cot__remover" aria-label={`Remover produtor ${i + 1}`} onClick={() => removerProdutor(c.id, i)}>
                                ×
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {!travada && c.podeEscolherProdutor && (
                      <button type="button" className="cot__link" onClick={() => incluirProdutor(c.id)}>
                        + Produtor
                      </button>
                    )}
                    {base && ps.length > 0 && (
                      <span className="cot__base">
                        {comissaoBase !== null ? (
                          <>
                            Comissão {base.nome}: <strong>{moeda.format(comissaoBase)}</strong>
                          </>
                        ) : (
                          <>Divisão: informe comissão % e prêmio líquido de {base.nome}.</>
                        )}
                      </span>
                    )}
                  </div>
                  </div>
                  <div className="cot__classif">
                    <div className="cot__bloco">
                      <h4 className="cot__bloco-titulo">Classificação</h4>
                      <ol className="cot__melhores" aria-label="3 melhores">
                        {[0, 1, 2].map((i) => {
                          const t = top[i];
                          const v = t ? variacao(t.valor, atualTotal) : null;
                          return (
                            <li key={i} className={`cot__melhor${t ? '' : ' cot__melhor--vazio'}${i === 0 && t ? ' cot__melhor--primeiro' : ''}`}>
                              <span className="cot__pos">{i + 1}º</span>
                              {t ? (
                                <>
                                  <strong className="cot__melhor-nome">{t.nome}</strong>
                                  <span className="cot__preco">{moeda.format(t.valor)}</span>
                                  {v ? (
                                    <small className={`cot__var cot__var--${v.classe}`}>{v.texto}</small>
                                  ) : (
                                    <small className="cot__var">{i > 0 && top[0] ? `+${moeda.format(t.valor - top[0].valor)} que o 1º` : ''}</small>
                                  )}
                                </>
                              ) : (
                                <span className="texto-discreto cot__melhor-nome">aguardando valor</span>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                    <div className="cot__bloco">
                      <label className="cot__bloco-titulo" htmlFor={`obs-cot-${c.id}`}>
                        Observações
                      </label>
                      <textarea
                        id={`obs-cot-${c.id}`}
                        className="cot__obs"
                        value={obs[c.id] ?? ''}
                        maxLength={2000}
                        disabled={travada}
                        placeholder="O que o cliente pediu, retorno combinado, condições…"
                        onChange={(e) => {
                          limparAvisos();
                          setObs((o) => ({ ...o, [c.id]: e.target.value }));
                        }}
                      />
                    </div>
                  </div>
                </div>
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

                  <div className="cot__tabela-rolante">
                    <table className="tabela cot__tabela">
                      <thead>
                        <tr>
                          <th>Seguradora</th>
                          <th className="cot__col-pct" title="Comissão escolhida no cálculo da seguradora">
                            Comis. %
                          </th>
                          <th className="cot__col-valor">Prêmio líq.</th>
                          <th className="cot__col-valor">Prêmio total</th>
                          <th className="cot__col-parc" title="Parcelas do prêmio (1 = à vista)">
                            Parc.
                          </th>
                          <th className="cot__col-valor">{rotuloExtra}</th>
                          <th className="cot__col-calc" title="Comissão da corretora: prêmio líquido × (comissão − co-corretor) %">
                            Comissão
                          </th>
                          <th className="cot__col-sit">Situação</th>
                          <th className="cot__col-obs">Observação</th>
                          <th className="cot__col-mais">
                            <span className="visualmente-oculto">Detalhes da comissão</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {ls.length === 0 && (
                          <tr>
                            <td colSpan={10} className="cad-vazio">
                              Nenhuma seguradora nesta cotação. Inclua abaixo.
                            </td>
                          </tr>
                        )}
                        {ls.map((l) => {
                          const p = posicao.get(l.seguradoraId);
                          const cr = comissaoReais(l);
                          const classes = [
                            p ? `valores__linha--top valores__linha--${p}` : '',
                            l.status === 'Recusada' ? 'valores__linha--recusada' : '',
                            base?.seguradoraId === l.seguradoraId ? 'cot__linha--base' : '',
                          ]
                            .filter(Boolean)
                            .join(' ');
                          const campo = (k: 'comissao' | 'premioLiquido' | 'premio' | 'extra' | 'cocorretor' | 'agenciamento', rotulo: string, ph: string) => (
                            <input
                              className="cot__num"
                              aria-label={`${rotulo} ${l.nome}`}
                              inputMode="decimal"
                              placeholder={ph}
                              value={l[k]}
                              disabled={travada}
                              onChange={(e) =>
                                alterar(c.id, l.seguradoraId, {
                                  [k]: e.target.value,
                                })
                              }
                              onBlur={() => formatar(c.id, l, k)}
                            />
                          );
                          const chaveDet = `${c.id}-${l.seguradoraId}`;
                          const aberto = detalhes[chaveDet] === true;
                          const pctCorretora = comissaoCorretora(l);
                          // Resumo no botão: o que já foi preenchido no detalhe.
                          const temDetalhe = !!(l.formaRecebimentoId || lerValor(l.cocorretor) || l.agenciamento.trim());
                          // Integração com a API da seguradora (24/11/2026)
                          const apiSeg = c.seguradoras.find((s) => s.seguradoraId === l.seguradoraId)?.api ?? null;
                          const ultimo = apiSeg?.ultimo ?? null;
                          const ofertas = ultimo?.ofertas ?? [];
                          const tituloApi = apiSeg
                            ? [
                                apiSeg.pronta ? 'Integrada: calcula pela API da seguradora.' : `Integração ainda não pronta: ${apiSeg.motivo ?? ''}`,
                                ultimo
                                  ? `Último cálculo (${new Date(ultimo.dataHora).toLocaleString('pt-BR')}): ${ultimo.situacao}${ultimo.mensagem ? ` — ${ultimo.mensagem}` : ''}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join('\n')
                            : '';
                          return (
                            <Fragment key={l.seguradoraId}>
                            <tr
                              className={classes || undefined}
                              onFocus={() =>
                                setFoco((f) => ({
                                  ...f,
                                  [c.id]: l.seguradoraId,
                                }))
                              }
                            >
                              <td className="cot__seg">
                                {p && <span className="valores__selo">{p}º</span>}
                                {l.nome}
                                {l.atual && <span className="cot__atual">atual</span>}
                                {apiSeg && (
                                  <span
                                    className={`cot__api cot__api--${apiSeg.pronta ? (ultimo?.situacao ?? 'pronta') : 'pendente'}`}
                                    title={tituloApi}
                                    aria-label={tituloApi}
                                  >
                                    API
                                  </span>
                                )}
                              </td>
                              <td>{campo('comissao', 'Comissão %', '%')}</td>
                              <td>{campo('premioLiquido', 'Prêmio líquido', '0,00')}</td>
                              <td>{campo('premio', 'Prêmio total', '0,00')}</td>
                              <td>
                                <input
                                  className="cot__num cot__parc"
                                  aria-label={`Parcelas ${l.nome}`}
                                  inputMode="numeric"
                                  placeholder="nº"
                                  title="Parcelas do prêmio (1 = à vista)"
                                  maxLength={2}
                                  value={l.parcelas}
                                  disabled={travada}
                                  onChange={(e) => alterar(c.id, l.seguradoraId, { parcelas: e.target.value.replace(/\D/g, '') })}
                                />
                              </td>
                              <td>{campo('extra', rotuloExtra, '0,00')}</td>
                              <td className={`tabela__num${cr !== null ? ' cot__calc' : ' texto-discreto'}`}>{cr !== null ? decimal.format(cr) : '—'}</td>
                              <td>
                                <select
                                  aria-label={`Situação ${l.nome}`}
                                  value={l.status}
                                  disabled={travada}
                                  onChange={(e) =>
                                    alterar(c.id, l.seguradoraId, {
                                      status: e.target.value as Status,
                                    })
                                  }
                                >
                                  <option value="Pendente">Pendente</option>
                                  <option value="Cotada">Cotada</option>
                                  <option value="Recusada">Recusada</option>
                                </select>
                              </td>
                              <td>
                                <input
                                  aria-label={`Observação ${l.nome}`}
                                  value={l.observacao}
                                  maxLength={2000}
                                  disabled={travada}
                                  placeholder="Coberturas, parcelas…"
                                  title={l.observacao || undefined}
                                  onChange={(e) =>
                                    alterar(c.id, l.seguradoraId, {
                                      observacao: e.target.value,
                                    })
                                  }
                                />
                              </td>
                              <td className="cot__col-mais">
                                <button
                                  type="button"
                                  className={`cot__mais${aberto ? ' cot__mais--aberto' : ''}${temDetalhe || ofertas.length ? ' cot__mais--preenchido' : ''}`}
                                  aria-expanded={aberto}
                                  aria-controls={`det-${chaveDet}`}
                                  aria-label={`Detalhes da comissão ${l.nome}`}
                                  title={ofertas.length ? 'Forma de recebimento, co-corretor, agenciamento e as ofertas da API' : 'Forma de recebimento, co-corretor e agenciamento'}
                                  onClick={() => setDetalhes((d) => ({ ...d, [chaveDet]: !aberto }))}
                                >
                                  <span aria-hidden="true">{aberto ? '▴' : '▾'}</span>
                                </button>
                              </td>
                            </tr>
                            {aberto && (
                              <tr id={`det-${chaveDet}`} className="cot__detalhe">
                                <td colSpan={10}>
                                  <div className="cot__detalhe-campos" role="group" aria-label={`Comissão ${l.nome}`}>
                                    <label>
                                      <span>Forma de recebimento</span>
                                      <select
                                        value={l.formaRecebimentoId}
                                        disabled={travada}
                                        onChange={(e) => alterar(c.id, l.seguradoraId, { formaRecebimentoId: e.target.value })}
                                      >
                                        <option value="">{c.formasRecebimento.length ? '— escolha —' : 'Nenhuma cadastrada (Configurações › Seguradoras)'}</option>
                                        {c.formasRecebimento.map((f) => (
                                          <option key={f.id} value={f.id}>
                                            {f.nome}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    <label>
                                      <span>% co-corretor</span>
                                      {campo('cocorretor', '% co-corretor', '0')}
                                    </label>
                                    <p className="cot__detalhe-calc">
                                      <span>% corretora</span>
                                      <strong>{pctCorretora !== null ? `${pct.format(pctCorretora)}%` : '—'}</strong>
                                    </p>
                                    <label>
                                      <span>Agenciamento %</span>
                                      {campo('agenciamento', 'Agenciamento %', '—')}
                                    </label>
                                  </div>
                                  {ofertas.length > 0 && (
                                    <div className="cot__ofertas" role="group" aria-label={`Ofertas da API ${l.nome}`}>
                                      <span className="cot__ofertas-titulo">
                                        Ofertas da {l.nome}
                                        {ultimo?.protocolo ? ` · nº ${ultimo.protocolo}` : ''}
                                      </span>
                                      {ofertas.map((o) => (
                                        <span key={o.codigo} className={`cot__oferta${o.codigo === ultimo?.escolhida ? ' cot__oferta--escolhida' : ''}`}>
                                          <span className="cot__oferta-nome" title={o.nome}>
                                            {o.nome}
                                          </span>
                                          <strong>{o.premioTotal !== null ? moeda.format(o.premioTotal) : '—'}</strong>
                                          {o.franquia !== null && <small>franquia {moeda.format(o.franquia)}</small>}
                                          {!travada && o.premioTotal !== null && (
                                            <button type="button" className="botao botao--discreto cot__oferta-usar" onClick={() => usarOferta(c, l.seguradoraId, o)}>
                                              Usar
                                            </button>
                                          )}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {!travada && (
                    <div className="valores__adicionar">
                      {(() => {
                        const restantes = c.disponiveis.filter((d) => !ls.some((l) => l.seguradoraId === d.id));
                        return restantes.length ? (
                          <>
                            <select
                              aria-label="Incluir seguradora"
                              value={adicionar[c.id] ?? ''}
                              onChange={(e) =>
                                setAdicionar((a) => ({
                                  ...a,
                                  [c.id]: e.target.value,
                                }))
                              }
                            >
                              <option value="">Incluir seguradora…</option>
                              {restantes.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.nome}
                                </option>
                              ))}
                            </select>
                            <button type="button" className="botao botao--discreto" disabled={!adicionar[c.id]} onClick={() => incluirSeguradora(c)}>
                              + Incluir
                            </button>
                          </>
                        ) : (
                          <small className="texto-discreto">Todas as seguradoras do ramo já estão na cotação.</small>
                        );
                      })()}
                      {(() => {
                        const prontas = c.seguradoras.filter((s) => s.api?.pronta && ls.some((l) => l.seguradoraId === s.seguradoraId));
                        const integradas = c.seguradoras.filter((s) => s.api).length;
                        if (!integradas) return null;
                        return (
                          <button
                            type="button"
                            className="botao botao--discreto valores__calcular"
                            disabled={!prontas.length || calculando !== null || salvando}
                            title={
                              prontas.length
                                ? `Salva e calcula pela API: ${prontas.map((s) => s.nome).join(', ')}. A comissão % de cada uma vai no cálculo.`
                                : 'Nenhuma seguradora desta cotação está com a integração pronta (passe o mouse no selo API de cada uma).'
                            }
                            onClick={() => void calcular(c)}
                          >
                            {calculando === c.id ? 'Calculando…' : `Calcular pela API${prontas.length ? ` (${prontas.length})` : ''}`}
                          </button>
                        );
                      })()}
                    </div>
                  )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="cliente__rodape">
        {erro && (
          <p className="alerta alerta--erro cliente__erro" role="alert">
            {erro}
          </p>
        )}
        {ok && (
          <p className="alerta alerta--sucesso cliente__erro" role="status">
            {ok}
          </p>
        )}
        <div className="cad-acoes-form">
          <span className="cad-acoes-form__dica">3 melhores: menor prêmio total. Comissão = prêmio líquido × (comissão − co-corretor) %. ▾ abre forma de recebimento, co-corretor e agenciamento.</span>
          <button
            type="button"
            className={salvarAoConcluir ? 'botao botao--primario' : 'botao botao--discreto'}
            onClick={async () => {
              if (salvarAoConcluir && cotacoes?.some((c) => ABERTA(c.status)) && !(await salvar())) return;
              aoConcluir();
            }}
            disabled={salvando}
          >
            {rotuloConcluir}
          </button>
          <button type="button" className={salvarAoConcluir ? 'botao botao--discreto' : 'botao botao--primario'} onClick={() => void salvar()} disabled={salvando || !cotacoes}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}
