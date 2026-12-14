'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { ModalCliente } from '@/components/clientes/ModalCliente';
import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarInteiro, formatarTelefone } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Buscar cliente (tela "pessoa"). Lista com busca por nome, CPF/CNPJ,
 * telefone, e-mail ou número de apólice; filtro de situação;
 * 50 por página. Clicar na linha abre a ficha (modal do cliente, em edição).
 *
 * Filtro do dashboard: clicar numa linha do dashboard abre esta tela com
 * ?verPor=grupo&valor=3&titulo=…&rotulo=… — só clientes com apólice vigente
 * daquela linha. "Exportar Excel" baixa a lista atual inteira (.xlsx).
 */

interface Item {
  id: number;
  nome: string;
  tipo: 'PF' | 'PJ';
  documento: string;
  situacao: string | null;
  regra: string | null;
  telefone: string | null;
  email: string | null;
  vigentes: number;
  proximoVencimento: string | null;
  /** Números das apólices vigentes (lista aberta pelo dashboard). */
  apolices: string | null;
}

interface Resposta {
  itens: Item[];
  total: number;
  pagina: number;
  tamanhoPagina: number;
}

const CLASSE_SITUACAO: Record<string, string> = {
  apolice_vigente: 'etiqueta--ok',
  apolice_encerrada: 'etiqueta--atencao',
};

export default function Pagina(): React.JSX.Element {
  // useSearchParams precisa de Suspense (a página é pré-renderizada).
  return (
    <Suspense fallback={null}>
      <BuscarCliente />
    </Suspense>
  );
}

function BuscarCliente(): React.JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const verPor = params.get('verPor') ?? '';
  const valor = params.get('valor') ?? '';
  /** Período do dashboard de produção ("AAAA-MM" ou "AAAA"): conta as apólices do período. */
  const periodo = params.get('periodo') ?? '';
  const drill = verPor && valor ? { titulo: params.get('titulo') ?? verPor, rotulo: params.get('rotulo') ?? valor } : null;
  const permissao = usePermissaoTela('pessoa');
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [situacao, setSituacao] = useState('');
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<(Resposta & { chave: string }) | null>(null);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<number | 'novo' | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Digitar espera 300 ms antes de buscar (não consulta a cada tecla).
  function aoDigitar(valor: string) {
    setBusca(valor);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      setTermo(valor.trim());
      setPagina(1);
    }, 300);
  }

  // A consulta atual; "carregando" = a resposta na tela ainda é de outra consulta.
  const qs = new URLSearchParams({ pagina: String(pagina) });
  if (termo) qs.set('busca', termo);
  if (situacao) qs.set('situacao', situacao);
  if (drill) {
    qs.set('verPor', verPor);
    qs.set('valor', valor);
    if (periodo) qs.set('periodo', periodo);
    const recorte = params.get('recorte');
    if (periodo && recorte) qs.set('recorte', recorte);
    const dataP = params.get('data');
    if (periodo && dataP === 'emissao') qs.set('data', dataP);
    const produtoP = params.get('produto');
    if (periodo && produtoP === 'consorcio') qs.set('produto', produtoP);
    const ramoP = params.get('ramo');
    if (periodo && ramoP && /^\d+$/.test(ramoP)) qs.set('ramo', ramoP);
  }
  const chave = `${qs}#${versao}`;
  const carregando = dados?.chave !== chave;

  useEffect(() => {
    let cancelado = false;
    api<Resposta>(`/api/clientes?${chave.split('#')[0]}`)
      .then((r) => {
        if (cancelado) return;
        setDados({ ...r, chave });
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [chave]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  // Exportação: os mesmos filtros, sem página; o nome do arquivo leva o filtro do dashboard.
  const qsExportar = new URLSearchParams(qs);
  qsExportar.delete('pagina');
  if (drill) qsExportar.set('nome', drill.rotulo);
  const filtrado = Boolean(termo || situacao || drill);

  function limparDrill() {
    setPagina(1);
    router.replace('/clientes');
  }

  const paginas = dados ? Math.max(1, Math.ceil(dados.total / dados.tamanhoPagina)) : 1;

  return (
    <div className="painel">
      <CabecalhoPainel
        titulo="Clientes"
        descricao={dados ? `${formatarInteiro(dados.total)} ${dados.total === 1 ? 'cliente' : 'clientes'}${filtrado ? ' encontrados' : ''}` : 'Buscar cliente'}
        acoes={
          <>
            <a
              className={`botao botao--discreto${!dados?.total ? ' botao--inativo' : ''}`}
              href={`/api/clientes/exportar?${qsExportar}`}
              download
              aria-disabled={!dados?.total}
              title="Baixar os clientes desta lista (todas as páginas) em Excel"
            >
              Exportar Excel
            </a>
            {/* Lista aberta pelo dashboard é só consulta: sem "Novo cliente" (usuário, 09/11/2026). */}
            {permissao?.incluir && !drill && (
              <button type="button" className="botao botao--primario" onClick={() => setAberto('novo')}>
                + Novo cliente
              </button>
            )}
          </>
        }
      />

      <div className="cad-barra">
        <label className="sr-apenas" htmlFor="busca-cliente">
          Buscar cliente
        </label>
        <input
          id="busca-cliente"
          className="cad-barra__busca"
          type="search"
          placeholder="Nome, CPF/CNPJ, telefone, e-mail ou nº da apólice…"
          value={busca}
          onChange={(e) => aoDigitar(e.target.value)}
          autoFocus
          autoComplete="off"
        />
        <select
          className="cad-barra__filtro"
          aria-label="Situação"
          value={situacao}
          onChange={(e) => {
            setSituacao(e.target.value);
            setPagina(1);
          }}
        >
          <option value="">Todas as situações</option>
          <option value="ativo">Ativos</option>
          <option value="inativo">Inativos</option>
          <option value="sem">Ainda não é cliente</option>
        </select>
      </div>

      {drill && (
        <div className="filtro-dashboard">
          <Link href="/dashboard/producao" className="filtro-dashboard__voltar">
            ← Dashboard
          </Link>
          <span className="filtro-dashboard__chip">
            <span className="filtro-dashboard__titulo">{drill.titulo}:</span> {drill.rotulo}
            <button type="button" onClick={limparDrill} aria-label="Tirar o filtro do dashboard" title="Tirar o filtro">
              ×
            </button>
          </span>
          <span className="texto-discreto">{periodo ? 'só clientes com apólice no período deste filtro' : 'só clientes com apólice vigente neste filtro'}</span>
        </div>
      )}

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="cad-tabela tabela-rolante clientes-lista" aria-busy={carregando}>
        <table className="tabela">
          <thead>
            <tr>
              <th>Nome</th>
              <th>CPF / CNPJ</th>
              <th>Situação</th>
              <th>Contato</th>
              {drill && <th>Apólice</th>}
              <th className="tabela__num" title={drill ? `Apólices ${periodo ? 'do período' : 'vigentes'} de ${drill.rotulo}` : 'Apólices vigentes'}>
                {drill && periodo ? 'Apólices' : 'Vigentes'}
              </th>
              <th>Próx. vencimento</th>
            </tr>
          </thead>
          <tbody>
            {dados?.itens.length === 0 && (
              <tr>
                <td colSpan={drill ? 8 : 7} className="cad-vazio">
                  {termo ? `Nenhum cliente encontrado para “${termo}”.` : 'Nenhum cliente com esses filtros.'}
                </td>
              </tr>
            )}
            {dados?.itens.map((c) => (
              <tr
                key={c.id}
                className="cad-linha--clicavel"
                tabIndex={0}
                onClick={() => setAberto(c.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setAberto(c.id);
                }}
                title="Abrir a ficha do cliente"
              >
                <td className="clientes-lista__nome">
                  {c.nome}
                  {c.tipo === 'PJ' && <span className="clientes-lista__pj">PJ</span>}
                </td>
                <td className="tabela__mono">{formatarDocumento(c.documento)}</td>
                <td>
                  <span className={`etiqueta ${(c.regra && CLASSE_SITUACAO[c.regra]) || 'etiqueta--tranquilo'}`}>{c.situacao ?? 'Não é cliente'}</span>
                </td>
                <td className="clientes-lista__contato">
                  {c.telefone || c.email ? (
                    <>
                      {c.telefone && <span>{formatarTelefone(c.telefone)}</span>}
                      {c.email && <small title={c.email}>{c.email}</small>}
                    </>
                  ) : (
                    <span className="texto-discreto">—</span>
                  )}
                </td>
                {drill && <td className="tabela__mono clientes-lista__apolices">{c.apolices ?? '—'}</td>}
                <td className="tabela__num">{c.vigentes || '—'}</td>
                <td>{formatarData(c.proximoVencimento)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dados && dados.total > 0 && (
        <div className="cad-rodape">
          <span className="texto-discreto">
            {formatarInteiro((pagina - 1) * dados.tamanhoPagina + 1)}–{formatarInteiro(Math.min(pagina * dados.tamanhoPagina, dados.total))} de{' '}
            {formatarInteiro(dados.total)}
          </span>
          {paginas > 1 && (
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
          )}
        </div>
      )}

      <ModalCliente aberto={aberto !== null} clienteId={typeof aberto === 'number' ? aberto : null} aoFechar={() => setAberto(null)} aoSalvar={recarregar} />
    </div>
  );
}
