'use client';

/** Valores da cotação: estado, cálculo pela API, gravação (useValoresCotacao). O desenho fica em ValoresCotacao.tsx e nos arquivos cartao-*.tsx. */
import { useEffect, useState } from 'react';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import {
  type OfertaApi,
  type ResultadoCalculo,
  type Cotacao,
  type Linha,
  type LinhaCanal,
  paraCanal,
  type LinhaProdutor,
  decimal,
  pct,
  ABERTA,
  lerValor,
  valido,
  fmt,
  paraLinha,
  paraLinhas,
  lerParcelas,
  paraProdutores,
} from './valores-cotacao-dados';

export interface PropsValoresCotacao {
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
}

/** Estado, efeitos e ações de ValoresCotacao (o componente só desenha). */
export function useValoresCotacao({
  ids,
  aviso,
  aoConcluir,
  rotuloConcluir = 'Concluir',
  salvarAoConcluir = false,
  aoEditarVeiculo,
  versaoVeiculo = 0,
}: PropsValoresCotacao) {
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
      {
        seguradoraId: s.id,
        nome: s.nome,
        premio: null,
        premioLiquido: null,
        comissao: null,
        cocorretor: null,
        agenciamento: null,
        parcelas: null,
        formaRecebimentoId: null,
        franquia: null,
        importanciaSegurada: null,
        status: 'Pendente',
        observacao: '',
        atual: false,
      },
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
        if ((lerValor(l.cocorretor) ?? 0) > (lerValor(l.comissao) ?? 0))
          return falha(`${c.ramo.nome} · ${l.nome}: a % do co-corretor não pode passar da comissão do negócio.`);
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
              canal: canais[c.id]?.canalId
                ? { canalId: Number(canais[c.id]!.canalId), localId: canais[c.id]!.localId ? Number(canais[c.id]!.localId) : null }
                : null,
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

  return {
    ids,
    aviso,
    aoConcluir,
    rotuloConcluir,
    salvarAoConcluir,
    aoEditarVeiculo,
    versaoVeiculo,
    cotacoes,
    setCotacoes,
    linhas,
    setLinhas,
    obs,
    setObs,
    canais,
    setCanais,
    produtores,
    setProdutores,
    foco,
    setFoco,
    detalhes,
    setDetalhes,
    adicionar,
    setAdicionar,
    erro,
    setErro,
    ok,
    setOk,
    salvando,
    setSalvando,
    calculando,
    setCalculando,
    chave,
    limparAvisos,
    alterar,
    formatar,
    incluirSeguradora,
    alterarProdutor,
    incluirProdutor,
    removerProdutor,
    salvar,
    calcular,
    usarOferta,
  };
}

export type ContextoValoresCotacao = ReturnType<typeof useValoresCotacao>;
