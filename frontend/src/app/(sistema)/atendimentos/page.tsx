'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { classeStatus, rotuloStatus, useOpcoesAtendimento } from '@/components/atendimentos/comum';
import { ModalNovoAtendimento } from '@/components/atendimentos/ModalNovoAtendimento';
import { ModalAtendimento } from '@/components/atendimentos/ModalAtendimento';
import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro, formatarDataHora } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Atendimentos › lista (usuário, 13/11/2026: "na tela de listar atendimentos eu também posso abrir por
 * ali um atendimento"). O sinistro é DO atendimento: abre junto ("+ Novo atendimento") ou de dentro do
 * detalhe — não há "abrir sinistro" avulso (usuário, 13/11/2026). 3 números, filtros e a
 * tabela; clicar abre o detalhe com os andamentos. "?abrir=<id>" abre direto (ficha do cliente,
 * Novo atendimento).
 */

interface Item {
  id: number;
  sinistro: { numero: string | null } | null;
  status: string;
  assunto: string;
  dataHora: string;
  ultimoAndamento: string | null;
  protocolo: string | null;
  cliente: string;
  produto: string | null;
  responsavel: string;
}
interface Resposta {
  numeros: { abertos: number; sinistros: number; concluidos: number };
  itens: Item[];
  total: number;
  pagina: number;
  tamanhoPagina: number;
}

export default function PaginaAtendimentos(): React.JSX.Element {
  // useSearchParams precisa de Suspense (a página é pré-renderizada).
  return (
    <Suspense fallback={null}>
      <Atendimentos />
    </Suspense>
  );
}

function Atendimentos(): React.JSX.Element {
  const permissao = usePermissaoTela('atendimento');
  const router = useRouter();
  const params = useSearchParams();
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [tipo, setTipo] = useState('');
  const [assunto, setAssunto] = useState('');
  const opcoes = useOpcoesAtendimento();
  const [situacao, setSituacao] = useState('abertos');
  const [pagina, setPagina] = useState(1);
  const [versao, setVersao] = useState(0);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  /** Último pedido respondido (filtros + versão): carregando = a tela pede outro. */
  const [respondido, setRespondido] = useState<string | null>(null);
  // "?novo=1" (link antigo /atendimentos/novo) já abre o Novo atendimento.
  const [novo, setNovo] = useState(() => params.get('novo') === '1');
  const abrir = Number(params.get('abrir')) || null;

  useEffect(() => {
    const t = setTimeout(() => {
      setTermo(busca.trim());
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  const consulta = new URLSearchParams({
    situacao,
    pagina: String(pagina),
    ...(termo ? { busca: termo } : {}),
    ...(tipo ? { sinistro: tipo } : {}),
    ...(assunto ? { assunto } : {}),
  }).toString();
  const pedido = `${consulta}|${versao}|${abrir ?? ''}`;
  const carregando = respondido !== pedido;

  useEffect(() => {
    let cancelado = false;
    api<Resposta>(`/api/atendimentos?${consulta}`)
      .then((r) => {
        if (cancelado) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)))
      .finally(() => !cancelado && setRespondido(pedido));
    return () => {
      cancelado = true;
    };
  }, [consulta, pedido]);

  const abrirDetalhe = (id: number | null) => router.replace(id ? `/atendimentos?abrir=${id}` : '/atendimentos', { scroll: false });
  const paginas = dados ? Math.max(1, Math.ceil(dados.total / dados.tamanhoPagina)) : 1;
  const n = dados?.numeros;

  return (
    <div className="painel painel--tela atendimentos">
      <CabecalhoPainel
        titulo="Atendimentos"
        descricao="Atendimentos dos clientes (com o sinistro, quando houver); só abre com produto ativo (apólice vigente)"
        acoes={
          permissao?.incluir && (
            <>
              <button type="button" className="botao botao--primario" onClick={() => setNovo(true)}>
                + Novo atendimento
              </button>
            </>
          )
        }
      />

      <div className="numeros numeros--compacto">
        <div className="numero">
          <span className="numero__rotulo">Em aberto</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.abertos) : '—'}</strong>
          <span className="numero__nota">abertos e em andamento</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Com sinistro</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.sinistros) : '—'}</strong>
          <span className="numero__nota">atendimentos em aberto com sinistro</span>
        </div>
        <div className="numero">
          <span className="numero__rotulo">Concluídos</span>
          <strong className="numero__valor">{n ? formatarInteiro(n.concluidos) : '—'}</strong>
          <span className="numero__nota">últimos 30 dias</span>
        </div>
      </div>

      <div className="cad-barra">
        <label className="sr-apenas" htmlFor="busca-atendimento">
          Buscar atendimento
        </label>
        <input
          id="busca-atendimento"
          className="cad-barra__busca"
          type="search"
          placeholder="Cliente, CPF/CNPJ, assunto, protocolo, nº do sinistro, da apólice ou do atendimento…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          autoComplete="off"
        />
        <select className="cad-barra__filtro" aria-label="Assunto" value={assunto} onChange={(e) => (setAssunto(e.target.value), setPagina(1))}>
          <option value="">Todos os assuntos</option>
          {opcoes?.assuntos.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nome}
            </option>
          ))}
        </select>
        <select className="cad-barra__filtro" aria-label="Sinistro" value={tipo} onChange={(e) => (setTipo(e.target.value), setPagina(1))}>
          <option value="">Com e sem sinistro</option>
          <option value="com">Com sinistro</option>
          <option value="sem">Sem sinistro</option>
        </select>
        <select className="cad-barra__filtro" aria-label="Situação" value={situacao} onChange={(e) => (setSituacao(e.target.value), setPagina(1))}>
          <option value="abertos">Em aberto</option>
          <option value="concluido">Concluídos</option>
          <option value="cancelado">Cancelados</option>
          <option value="todos">Todas as situações</option>
        </select>
      </div>

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="cad-tabela tabela-rolante atendimentos__tabela" aria-busy={carregando}>
        <table className="tabela">
          <thead>
            <tr>
              <th>Nº</th>
              <th>Sinistro</th>
              <th>Cliente</th>
              <th>Produto</th>
              <th>Assunto</th>
              <th>Situação</th>
              <th>Aberto em</th>
              <th>Responsável</th>
            </tr>
          </thead>
          <tbody>
            {dados?.itens.length === 0 && (
              <tr>
                <td colSpan={8} className="cad-vazio">
                  {termo
                    ? `Nada encontrado para “${termo}”.`
                    : situacao === 'abertos'
                      ? 'Nenhum atendimento em aberto.'
                      : 'Nenhum atendimento com esses filtros.'}
                </td>
              </tr>
            )}
            {dados?.itens.map((a) => (
              <tr
                key={a.id}
                className="cad-linha--clicavel"
                tabIndex={0}
                onClick={() => abrirDetalhe(a.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') abrirDetalhe(a.id);
                }}
                title="Abrir o atendimento"
              >
                <td className="tabela__mono">{a.id}</td>
                <td>
                  {a.sinistro ? (
                    <span className="etiqueta etiqueta--critico" title={a.sinistro.numero ? `Nº do sinistro: ${a.sinistro.numero}` : 'Sinistro aberto'}>
                      Sinistro
                    </span>
                  ) : (
                    <span className="texto-discreto">—</span>
                  )}
                </td>
                <td>{a.cliente}</td>
                <td className="atendimentos__produto" title={a.produto ?? undefined}>
                  {a.produto ?? '—'}
                </td>
                <td className="atendimentos__assunto" title={a.assunto}>
                  {a.assunto}
                  {a.protocolo && <small className="ficha__sub">protocolo {a.protocolo}</small>}
                </td>
                <td>
                  <span className={`etiqueta ${classeStatus(a.status)}`}>{rotuloStatus(a.status)}</span>
                </td>
                <td>{formatarDataHora(a.dataHora)}</td>
                <td>{a.responsavel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dados && dados.total > dados.tamanhoPagina && (
        <div className="cad-rodape">
          <span className="texto-discreto">
            {formatarInteiro((pagina - 1) * dados.tamanhoPagina + 1)}–{formatarInteiro(Math.min(pagina * dados.tamanhoPagina, dados.total))} de{' '}
            {formatarInteiro(dados.total)}
          </span>
          <span className="cad-paginas">
            <button type="button" className="botao botao--discreto" disabled={pagina <= 1 || carregando} onClick={() => setPagina((p) => p - 1)}>
              Anterior
            </button>
            <span>
              Página {pagina} de {paginas}
            </span>
            <button type="button" className="botao botao--discreto" disabled={pagina >= paginas || carregando} onClick={() => setPagina((p) => p + 1)}>
              Próxima
            </button>
          </span>
        </div>
      )}

      <ModalNovoAtendimento
        aberto={novo}
        aoFechar={() => setNovo(false)}
        aoCriar={(a) => {
          setNovo(false);
          setVersao((v) => v + 1);
          abrirDetalhe(a.id);
        }}
      />

      <ModalAtendimento id={abrir} aoFechar={() => abrirDetalhe(null)} aoMudar={() => setVersao((v) => v + 1)} podeEditar={!!permissao?.editar} />
    </div>
  );
}
