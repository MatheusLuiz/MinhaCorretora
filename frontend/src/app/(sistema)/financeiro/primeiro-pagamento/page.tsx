'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarInteiro, formatarMoeda, formatarTelefone } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Financeiro › Pendentes do 1º pagamento (tela "pendencia_pagamento"; usuário, 16/11/2026: "crie outra parte de
 * pendentes do primeiro pagamento na parte de financeiro").
 *
 * QUADRO: A vencer › Vencidas › Pagas (últimos 30 dias).
 *  - O cartão nasce sozinho na importação do Quiver (uma por apólice), com o vencimento e a forma da 1ª parcela;
 *  - "A vencer" e "Vencidas" são a mesma situação (pendente), separadas pela data de hoje;
 *  - O financeiro dá a baixa: Paga, ou Cancelar (não vai ser paga: sai do quadro). Perfil com editar na tela.
 */

type Status = 'pendente' | 'paga' | 'cancelada';
type Coluna = 'avencer' | 'vencida' | 'paga';

interface Pendencia {
  id: number;
  status: Status;
  vencimento: string | null;
  forma: string | null;
  parcelas: number | null;
  cliente: { id: number; nome: string; documento: string; telefone: string | null };
  apolice: { numero: string | null; seguradora: string; ramo: string; tipo: string; inicio: string | null; premioTotal: number | null };
  resolvidoEm: string | null;
  resolvidoPor: string | null;
}

const COLUNAS: { chave: Coluna; titulo: string; dica: string }[] = [
  { chave: 'avencer', titulo: 'A vencer', dica: '1ª parcela ainda no prazo' },
  { chave: 'vencida', titulo: 'Vencidas', dica: '1ª parcela venceu e ainda não teve baixa' },
  { chave: 'paga', titulo: 'Pagas', dica: 'Baixa dada pelo financeiro · últimos 30 dias' },
];

const DIA = 86_400_000;
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / DIA);

function prazo(vencimento: string | null, hoje: string): { texto: string; urgente: boolean } {
  if (!vencimento) return { texto: 'sem vencimento', urgente: false };
  const d = diasEntre(hoje, vencimento);
  if (d === 0) return { texto: 'vence hoje', urgente: true };
  if (d > 0) return { texto: d === 1 ? 'vence amanhã' : `em ${d} dias`, urgente: d <= 3 };
  return { texto: `venceu há ${-d} dia${d < -1 ? 's' : ''}`, urgente: true };
}

export default function PrimeiroPagamento(): React.JSX.Element {
  const permissao = usePermissaoTela('pendencia_pagamento');
  const podeMudar = !!permissao?.editar;
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [versao, setVersao] = useState(0);
  const [dados, setDados] = useState<{ chave: string; hoje: string; itens: Pendencia[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mudancas, setMudancas] = useState<Record<number, Status>>({});
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<Coluna | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const chave = `${termo}#${versao}`;
  const carregando = dados?.chave !== chave;

  useEffect(() => {
    let cancelado = false;
    const t = chave.split('#')[0];
    api<{ hoje: string; itens: Pendencia[] }>(`/api/pendencias-pagamento${t ? `?${new URLSearchParams({ busca: t })}` : ''}`)
      .then((r) => {
        if (cancelado) return;
        setDados({ chave, hoje: r.hoje, itens: r.itens });
        setMudancas({});
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [chave]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  function aoDigitar(valor: string) {
    setBusca(valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setTermo(valor.trim()), 300);
  }

  async function mudar(p: Pendencia, novo: Status) {
    if (p.status === novo) return;
    setMudancas((m) => ({ ...m, [p.id]: novo }));
    try {
      await api(`/api/pendencias-pagamento/${p.id}/status`, { metodo: 'PUT', corpo: { status: novo } });
      setErro(null);
      recarregar();
    } catch (e) {
      setMudancas((m) => Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== p.id)));
      setErro(mensagemDeErro(e));
    }
  }

  const hoje = dados?.hoje ?? new Date().toISOString().slice(0, 10);
  const itens = (dados?.itens ?? []).map((p) => (mudancas[p.id] ? { ...p, status: mudancas[p.id]! } : p));
  const colunaDe = (p: Pendencia): Coluna | null =>
    p.status === 'paga' ? 'paga' : p.status === 'cancelada' ? null : p.vencimento && p.vencimento < hoje ? 'vencida' : 'avencer';
  const vencidas = itens.filter((p) => colunaDe(p) === 'vencida').length;
  const emAberto = itens.filter((p) => p.status === 'pendente').length;

  return (
    <div className="painel painel--tela painel--quadro">
      <CabecalhoPainel
        titulo="Pendentes do 1º pagamento"
        descricao={
          dados
            ? `${formatarInteiro(emAberto)} em aberto · ${formatarInteiro(vencidas)} vencidas · entram sozinhas na importação do Quiver`
            : 'Entram sozinhas na importação do Quiver'
        }
      />

      <div className="cad-barra">
        <label className="sr-apenas" htmlFor="busca-pagamento">
          Buscar pendência
        </label>
        <input
          id="busca-pagamento"
          className="cad-barra__busca"
          type="search"
          placeholder="Cliente ou CPF/CNPJ…"
          value={busca}
          onChange={(e) => aoDigitar(e.target.value)}
          autoComplete="off"
        />
      </div>

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="kanban kanban--3" aria-busy={carregando}>
        {COLUNAS.map((col) => {
          const cards = itens.filter((p) => colunaDe(p) === col.chave);
          return (
            <section
              key={col.chave}
              className={`kanban__coluna kanban__coluna--${col.chave}${alvo === col.chave ? ' kanban__coluna--alvo' : ''}`}
              aria-label={col.titulo}
              onDragOver={(e) => {
                if (arrastando === null) return;
                e.preventDefault();
                setAlvo(col.chave);
              }}
              onDragLeave={() => setAlvo((x) => (x === col.chave ? null : x))}
              onDrop={(e) => {
                e.preventDefault();
                const p = itens.find((x) => x.id === arrastando);
                setArrastando(null);
                setAlvo(null);
                if (!p) return;
                // A vencer / Vencidas é a data que decide: soltar em qualquer uma das duas = pendente.
                void mudar(p, col.chave === 'paga' ? 'paga' : 'pendente');
              }}
            >
              <header className="kanban__cabecalho" title={col.dica}>
                <h2>{col.titulo}</h2>
                <span className="kanban__qtd">{cards.length}</span>
              </header>
              <div className="kanban__cartoes">
                {cards.length === 0 && <p className="kanban__vazio">{col.dica}</p>}
                {cards.map((p) => {
                  const pz = prazo(p.vencimento, hoje);
                  return (
                    <article
                      key={p.id}
                      className={`kanban__cartao${arrastando === p.id ? ' kanban__cartao--arrastando' : ''}`}
                      draggable={podeMudar}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(p.id));
                        setArrastando(p.id);
                      }}
                      onDragEnd={() => {
                        setArrastando(null);
                        setAlvo(null);
                      }}
                      tabIndex={0}
                    >
                      <div className="kanban__topo">
                        <span className="kanban__ramo">{p.apolice.ramo}</span>
                        {p.status === 'pendente' ? (
                          <span
                            className={`kanban__prazo${pz.urgente ? ' kanban__prazo--urgente' : ''}`}
                            title={`Vencimento da 1ª parcela: ${formatarData(p.vencimento) || '—'}`}
                          >
                            {pz.texto}
                          </span>
                        ) : (
                          <span className="kanban__num" title={p.resolvidoPor ? `Baixa por ${p.resolvidoPor}` : undefined}>
                            {formatarData(p.resolvidoEm)}
                          </span>
                        )}
                      </div>
                      <strong className="kanban__cliente">{p.cliente.nome}</strong>
                      <span className="kanban__tipo">
                        {formatarDocumento(p.cliente.documento)}
                        {p.cliente.telefone ? ` · ${formatarTelefone(p.cliente.telefone)}` : ''}
                      </span>
                      <div className="pendencia__linhas">
                        <span>
                          Apólice <strong>{p.apolice.numero ?? 'sem número'}</strong> · {p.apolice.seguradora}
                        </span>
                        <span>
                          {p.apolice.tipo}
                          {p.apolice.premioTotal !== null ? ` · prêmio ${formatarMoeda(p.apolice.premioTotal)}` : ''}
                          {p.parcelas ? ` em ${p.parcelas}x` : ''}
                        </span>
                        <span>
                          1ª parcela <strong>{formatarData(p.vencimento) || '—'}</strong>
                          {p.forma ? ` · ${p.forma}` : ''}
                        </span>
                      </div>
                      {podeMudar && (
                        <div className="kanban__acoes">
                          {p.status === 'pendente' ? (
                            <>
                              <button type="button" onClick={() => void mudar(p, 'paga')}>
                                Paga
                              </button>
                              <button
                                type="button"
                                onClick={() => void mudar(p, 'cancelada')}
                                title="Não vai ser paga (apólice cancelada, cliente desistiu…): sai do quadro"
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <button type="button" onClick={() => void mudar(p, 'pendente')}>
                              Voltar p/ pendente
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
