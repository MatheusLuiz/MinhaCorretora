'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarInteiro, formatarTelefone } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Administrativo › Pendências de importação (tela "importacao_pendente"; usuário, 13/11/2026: "quando for
 * teleport - loja, teleport escritório e porto atendimento, o sistema deve cadastrar o cliente sem
 * seguir com uma cotação em si. neste caso deve ter um outro kanban da parte do administrativo com
 * as informações pendentes de importação").
 *
 * QUADRO: Aguardando importação › Importadas › Descartadas (as duas últimas: últimos 30 dias).
 *  - O cartão nasce no cadastro do cliente (grupo de produção sem cotação);
 *  - Quando a apólice do mesmo cliente e ramo chega pela importação, ele passa sozinho para "Importadas";
 *  - Arrastar ou usar os botões do cartão muda a situação (perfil com editar na tela).
 */

type Status = 'pendente' | 'importada' | 'descartada';

interface Pendencia {
  id: number;
  status: Status;
  data: string;
  cliente: { id: number; nome: string; documento: string; telefone: string | null };
  tipo: string;
  ramo: string;
  grupo: string;
  local: string | null;
  produtor: string | null;
  responsavel: string;
  observacao: string | null;
  apolice: { numero: string | null; seguradora: string; inicio: string } | null;
  resolvidoEm: string | null;
}

const COLUNAS: { chave: Status; titulo: string; dica: string }[] = [
  { chave: 'pendente', titulo: 'Aguardando importação', dica: 'Cliente cadastrado, esperando a apólice chegar pela importação' },
  { chave: 'importada', titulo: 'Importadas', dica: 'Apólice chegou (ou marcada à mão) · últimos 30 dias' },
  { chave: 'descartada', titulo: 'Descartadas', dica: 'Não vai virar apólice · últimos 30 dias' },
];

const ACOES: Record<Status, { para: Status; rotulo: string }[]> = {
  pendente: [
    { para: 'importada', rotulo: 'Importada' },
    { para: 'descartada', rotulo: 'Descartar' },
  ],
  importada: [{ para: 'pendente', rotulo: 'Voltar p/ pendente' }],
  descartada: [{ para: 'pendente', rotulo: 'Voltar p/ pendente' }],
};

const diasDesde = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

export default function Pendencias(): React.JSX.Element {
  const permissao = usePermissaoTela('importacao_pendente');
  const podeMudar = !!permissao?.editar;
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [versao, setVersao] = useState(0);
  const [dados, setDados] = useState<{ chave: string; itens: Pendencia[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mudancas, setMudancas] = useState<Record<number, Status>>({});
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<Status | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const chave = `${termo}#${versao}`;
  const carregando = dados?.chave !== chave;

  useEffect(() => {
    let cancelado = false;
    const t = chave.split('#')[0];
    api<{ itens: Pendencia[] }>(`/api/pendencias${t ? `?${new URLSearchParams({ busca: t })}` : ''}`)
      .then((r) => {
        if (cancelado) return;
        setDados({ chave, itens: r.itens });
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
      await api(`/api/pendencias/${p.id}/status`, { metodo: 'PUT', corpo: { status: novo } });
      setErro(null);
      recarregar();
    } catch (e) {
      setMudancas((m) => Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== p.id)));
      setErro(mensagemDeErro(e));
    }
  }

  const itens = (dados?.itens ?? []).map((p) => (mudancas[p.id] ? { ...p, status: mudancas[p.id]! } : p));
  const pendentes = itens.filter((p) => p.status === 'pendente').length;

  return (
    <div className="painel painel--tela painel--quadro">
      <CabecalhoPainel
        titulo="Pendências de importação"
        descricao={
          dados
            ? `${formatarInteiro(pendentes)} aguardando importação · Teleport e Porto Atendimento não abrem cotação`
            : 'Teleport e Porto Atendimento não abrem cotação'
        }
      />

      <div className="cad-barra">
        <label className="sr-apenas" htmlFor="busca-pendencia">
          Buscar pendência
        </label>
        <input
          id="busca-pendencia"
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
          const cards = itens.filter((p) => p.status === col.chave);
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
                // Importada/descartada só voltam para pendente (não pula de uma para a outra).
                if (p.status !== 'pendente' && col.chave !== 'pendente') return setErro('Volte o cartão para "Aguardando importação" antes.');
                void mudar(p, col.chave);
              }}
            >
              <header className="kanban__cabecalho" title={col.dica}>
                <h2>{col.titulo}</h2>
                <span className="kanban__qtd">{cards.length}</span>
              </header>
              <div className="kanban__cartoes">
                {cards.length === 0 && <p className="kanban__vazio">{col.dica}</p>}
                {cards.map((p) => {
                  const dias = diasDesde(p.data);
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
                        <span className="kanban__ramo">{p.ramo}</span>
                        {p.status === 'pendente' ? (
                          <span className={`kanban__prazo${dias > 7 ? ' kanban__prazo--urgente' : ''}`} title={`Cadastrado em ${formatarData(p.data)}`}>
                            {dias === 0 ? 'hoje' : `há ${dias} dia${dias > 1 ? 's' : ''}`}
                          </span>
                        ) : (
                          <span className="kanban__num">{formatarData(p.resolvidoEm)}</span>
                        )}
                      </div>
                      <strong className="kanban__cliente">{p.cliente.nome}</strong>
                      <span className="kanban__tipo">
                        {formatarDocumento(p.cliente.documento)}
                        {p.cliente.telefone ? ` · ${formatarTelefone(p.cliente.telefone)}` : ''}
                      </span>
                      <div className="pendencia__linhas">
                        <span>
                          <strong>{p.tipo}</strong> · {p.grupo}
                          {p.local ? ` · ${p.local}` : ''}
                        </span>
                        {p.produtor && <span>Produtor: {p.produtor}</span>}
                        {p.apolice && (
                          <span>
                            Apólice <strong>{p.apolice.numero ?? 'sem número'}</strong> · {p.apolice.seguradora} · início {formatarData(p.apolice.inicio)}
                          </span>
                        )}
                      </div>
                      {p.observacao && <span className="pendencia__obs">{p.observacao}</span>}
                      <div className="kanban__rodape">
                        <span className="pendencia__data">cadastro {formatarData(p.data)}</span>
                        <span className="kanban__resp" title={`Cadastrado por ${p.responsavel}`}>
                          {iniciais(p.responsavel)}
                        </span>
                      </div>
                      {podeMudar && (
                        <div className="kanban__acoes">
                          {ACOES[p.status].map((a) => (
                            <button key={a.para} type="button" onClick={() => void mudar(p, a.para)}>
                              {a.rotulo}
                            </button>
                          ))}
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
