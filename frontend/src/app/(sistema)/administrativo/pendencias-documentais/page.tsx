'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Modal } from '@/components/Modal';
import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarInteiro, formatarTelefone } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Administrativo › Pendências documentais (tela "pendencia_documento"; usuário, 16/11/2026: "Em administrativo
 * deve criar um pendencias documenteais, para os casos que tiverem faltando realizar algum tipo de envio de
 * documento/fazer a vistoria do carro").
 *
 * QUADRO: Pendentes › Enviado / agendado › Concluídas (últimos 30 dias). Descartada sai do quadro.
 *  - Manual: "+ Nova pendência" (cliente, Documento ou Vistoria, o que falta, prazo) — perfil com incluir;
 *  - Automática: a importação abre a vistoria de toda apólice nova de Auto (seguro novo, não zero km);
 *  - Arrastar ou usar os botões do cartão muda a situação (perfil com editar).
 */

type Status = 'pendente' | 'enviado' | 'concluida' | 'descartada';
type Tipo = 'documento' | 'vistoria';

interface Pendencia {
  id: number;
  status: Status;
  tipo: Tipo;
  descricao: string;
  prazo: string | null;
  origem: 'manual' | 'automatica';
  data: string;
  responsavel: string | null;
  cliente: { id: number; nome: string; documento: string; telefone: string | null };
  apolice: { numero: string | null; seguradora: string; ramo: string; inicio: string | null } | null;
  resolvidoEm: string | null;
}

const COLUNAS: { chave: Exclude<Status, 'descartada'>; titulo: string; dica: string }[] = [
  { chave: 'pendente', titulo: 'Pendentes', dica: 'Falta o cliente enviar o documento ou fazer a vistoria' },
  { chave: 'enviado', titulo: 'Enviado / agendado', dica: 'Documento enviado ou vistoria agendada, esperando o retorno' },
  { chave: 'concluida', titulo: 'Concluídas', dica: 'Resolvidas · últimos 30 dias' },
];

const ACOES: Record<Status, { para: Status; rotulo: string }[]> = {
  pendente: [
    { para: 'enviado', rotulo: 'Enviado / agendado' },
    { para: 'concluida', rotulo: 'Concluir' },
    { para: 'descartada', rotulo: 'Descartar' },
  ],
  enviado: [
    { para: 'concluida', rotulo: 'Concluir' },
    { para: 'pendente', rotulo: 'Voltar p/ pendente' },
    { para: 'descartada', rotulo: 'Descartar' },
  ],
  concluida: [{ para: 'pendente', rotulo: 'Voltar p/ pendente' }],
  descartada: [],
};

const TIPOS: Record<Tipo, string> = { documento: 'Documento', vistoria: 'Vistoria' };

const DIA = 86_400_000;
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

function rotuloPrazo(prazo: string | null, data: string, hoje: string): { texto: string; urgente: boolean; dica: string } {
  if (prazo) {
    const d = Math.round((Date.parse(prazo) - Date.parse(hoje)) / DIA);
    const dica = `Prazo: ${formatarData(prazo)}`;
    if (d === 0) return { texto: 'prazo hoje', urgente: true, dica };
    if (d > 0) return { texto: d === 1 ? 'prazo amanhã' : `prazo em ${d} dias`, urgente: d <= 2, dica };
    return { texto: `atrasada ${-d} dia${d < -1 ? 's' : ''}`, urgente: true, dica };
  }
  const dias = Math.max(0, Math.floor((Date.parse(hoje) - Date.parse(data.slice(0, 10))) / DIA));
  return { texto: dias === 0 ? 'hoje' : `há ${dias} dia${dias > 1 ? 's' : ''}`, urgente: dias > 7, dica: `Aberta em ${formatarData(data)}` };
}

interface Achado {
  id: number;
  nome: string;
  documento: string;
}

/** Nova pendência manual: cliente, tipo, o que falta e prazo. */
function NovaPendencia({ aberto, aoFechar, aoCriar }: { aberto: boolean; aoFechar: () => void; aoCriar: () => void }): React.JSX.Element {
  const [cliente, setCliente] = useState<Achado | null>(null);
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<Achado[] | null>(null);
  const [tipo, setTipo] = useState<Tipo>('documento');
  const [descricao, setDescricao] = useState('');
  const [prazo, setPrazo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  function fechar() {
    if (temporizador.current) clearTimeout(temporizador.current);
    setCliente(null);
    setBusca('');
    setAchados(null);
    setTipo('documento');
    setDescricao('');
    setPrazo('');
    setErro(null);
    aoFechar();
  }

  function aoDigitar(valor: string) {
    setBusca(valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    const termo = valor.trim();
    if (termo.length < 3) {
      setAchados(null);
      return;
    }
    temporizador.current = setTimeout(() => {
      api<{ itens: Achado[] }>(`/api/clientes?${new URLSearchParams({ busca: termo })}`)
        .then((r) => setAchados(r.itens.slice(0, 8).map((c) => ({ id: c.id, nome: c.nome, documento: c.documento }))))
        .catch((e) => setErro(mensagemDeErro(e)));
    }, 300);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!cliente) return setErro('Escolha o cliente.');
    if (!descricao.trim()) return setErro('Diga o que está faltando.');
    setErro(null);
    setSalvando(true);
    try {
      await api('/api/pendencias-documentais', { metodo: 'POST', corpo: { pessoaId: cliente.id, tipo, descricao, prazo } });
      aoCriar();
      fechar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal aberto={aberto} aoFechar={fechar} titulo="Nova pendência documental" descricao="Documento a enviar ou vistoria do carro" tamanho="medio">
      <form className="cad-form" onSubmit={(e) => void salvar(e)} noValidate>
        {erro && (
          <p className="alerta alerta--erro" role="alert">
            {erro}
          </p>
        )}
        <div className="cad-form__campos">
          <div className="cad-campo cad-campo--largo">
            <label htmlFor="pd-cliente">
              Cliente <span className="cad-campo__obrigatorio">*</span>
            </label>
            {cliente ? (
              <div className="nova-cot__cliente">
                <div>
                  <strong>{cliente.nome}</strong>
                  <small className="tabela__mono">{formatarDocumento(cliente.documento)}</small>
                </div>
                <button type="button" className="botao botao--discreto" onClick={() => setCliente(null)}>
                  Trocar cliente
                </button>
              </div>
            ) : (
              <>
                <input
                  id="pd-cliente"
                  type="search"
                  placeholder="Nome ou CPF/CNPJ do cliente…"
                  value={busca}
                  onChange={(e) => aoDigitar(e.target.value)}
                  autoComplete="off"
                  autoFocus
                />
                {achados && achados.length === 0 && <span className="cad-campo__ajuda">Nenhum cliente encontrado.</span>}
                {achados && achados.length > 0 && (
                  <ul className="nova-cot__achados">
                    {achados.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setCliente(c);
                            setAchados(null);
                          }}
                        >
                          <strong>{c.nome}</strong>
                          <small className="tabela__mono">{formatarDocumento(c.documento)}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="cad-campo">
            <label htmlFor="pd-tipo">
              Tipo <span className="cad-campo__obrigatorio">*</span>
            </label>
            <select id="pd-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
              <option value="documento">Documento</option>
              <option value="vistoria">Vistoria do carro</option>
            </select>
          </div>
          <div className="cad-campo">
            <label htmlFor="pd-prazo">Prazo</label>
            <input id="pd-prazo" type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
          </div>
          <div className="cad-campo cad-campo--largo">
            <label htmlFor="pd-descricao">
              O que está faltando <span className="cad-campo__obrigatorio">*</span>
            </label>
            <textarea
              id="pd-descricao"
              maxLength={500}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder={tipo === 'vistoria' ? 'Ex.: agendar vistoria prévia do veículo na Porto' : 'Ex.: CNH do condutor e comprovante de residência'}
            />
          </div>
        </div>
        <div className="cad-acoes-form">
          <button type="button" className="botao botao--discreto" onClick={fechar} disabled={salvando}>
            Cancelar
          </button>
          <button type="submit" className="botao botao--primario" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function PendenciasDocumentais(): React.JSX.Element {
  const permissao = usePermissaoTela('pendencia_documento');
  const podeMudar = !!permissao?.editar;
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [versao, setVersao] = useState(0);
  const [dados, setDados] = useState<{ chave: string; hoje: string; itens: Pendencia[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mudancas, setMudancas] = useState<Record<number, Status>>({});
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<Status | null>(null);
  const [novaAberta, setNovaAberta] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const chave = `${termo}#${versao}`;
  const carregando = dados?.chave !== chave;

  useEffect(() => {
    let cancelado = false;
    const t = chave.split('#')[0];
    api<{ hoje: string; itens: Pendencia[] }>(`/api/pendencias-documentais${t ? `?${new URLSearchParams({ busca: t })}` : ''}`)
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
      await api(`/api/pendencias-documentais/${p.id}/status`, { metodo: 'PUT', corpo: { status: novo } });
      setErro(null);
      recarregar();
    } catch (e) {
      setMudancas((m) => Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== p.id)));
      setErro(mensagemDeErro(e));
    }
  }

  const hoje = dados?.hoje ?? new Date().toISOString().slice(0, 10);
  const itens = (dados?.itens ?? []).map((p) => (mudancas[p.id] ? { ...p, status: mudancas[p.id]! } : p));
  const abertas = itens.filter((p) => p.status === 'pendente' || p.status === 'enviado');
  const vistorias = abertas.filter((p) => p.tipo === 'vistoria').length;

  return (
    <div className="painel painel--tela painel--quadro">
      <CabecalhoPainel
        titulo="Pendências documentais"
        descricao={
          dados
            ? `${formatarInteiro(abertas.length)} em aberto (${formatarInteiro(abertas.length - vistorias)} de documento, ${formatarInteiro(vistorias)} de vistoria)`
            : 'Documento a enviar ou vistoria do carro'
        }
      />

      <div className="cad-barra">
        <label className="sr-apenas" htmlFor="busca-documental">
          Buscar pendência
        </label>
        <input
          id="busca-documental"
          className="cad-barra__busca"
          type="search"
          placeholder="Cliente ou CPF/CNPJ…"
          value={busca}
          onChange={(e) => aoDigitar(e.target.value)}
          autoComplete="off"
        />
        {permissao?.incluir && (
          <button type="button" className="botao botao--primario" onClick={() => setNovaAberta(true)}>
            + Nova pendência
          </button>
        )}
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
              className={`kanban__coluna kanban__coluna--doc-${col.chave}${alvo === col.chave ? ' kanban__coluna--alvo' : ''}`}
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
                if (p) void mudar(p, col.chave);
              }}
            >
              <header className="kanban__cabecalho" title={col.dica}>
                <h2>{col.titulo}</h2>
                <span className="kanban__qtd">{cards.length}</span>
              </header>
              <div className="kanban__cartoes">
                {cards.length === 0 && <p className="kanban__vazio">{col.dica}</p>}
                {cards.map((p) => {
                  const pz = rotuloPrazo(p.prazo, p.data, hoje);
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
                        <span className="kanban__ramo">{TIPOS[p.tipo]}</span>
                        {p.status === 'concluida' ? (
                          <span className="kanban__num">{formatarData(p.resolvidoEm)}</span>
                        ) : (
                          <span className={`kanban__prazo${pz.urgente ? ' kanban__prazo--urgente' : ''}`} title={pz.dica}>
                            {pz.texto}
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
                          <strong>{p.descricao}</strong>
                        </span>
                        {p.apolice && (
                          <span>
                            {p.apolice.ramo} · apólice <strong>{p.apolice.numero ?? 'sem número'}</strong> · {p.apolice.seguradora}
                            {p.apolice.inicio ? ` · início ${formatarData(p.apolice.inicio)}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="kanban__rodape">
                        <span className="pendencia__data">
                          {p.origem === 'automatica' ? 'aberta pela importação' : 'aberta'} {formatarData(p.data)}
                        </span>
                        {p.responsavel && (
                          <span className="kanban__resp" title={`Aberta por ${p.responsavel}`}>
                            {iniciais(p.responsavel)}
                          </span>
                        )}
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

      <NovaPendencia aberto={novaAberta} aoFechar={() => setNovaAberta(false)} aoCriar={recarregar} />
    </div>
  );
}
