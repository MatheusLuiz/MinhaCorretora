'use client';

import { useCallback, useEffect, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';
import { Confirmacao } from './Confirmacao';
import { FormularioCadastro, type AbaExtra } from './FormularioCadastro';
import type { Campo, Definicao, Pagina, Registro } from './tipos';
import { formatarData } from '@/lib/formatos';

type Situacao = 'ativos' | 'desabilitados' | 'todos';

function exibir(c: Campo, r: Registro): React.ReactNode {
  const v = r[c.nome];
  if (c.tipo === 'referencia') return (r[`${c.nome}__rotulo`] as string | null) ?? '—';
  if (v === null || v === undefined || v === '') return '—';
  if (c.tipo === 'booleano') return v ? 'Sim' : '—';
  if (c.tipo === 'data') return formatarData(String(v));
  if (c.tipo === 'selecao') return c.opcoes?.find((o) => String(o.valor) === String(v))?.rotulo ?? String(v);
  if (c.tipo === 'multisselecao') {
    // Campo de ligação (ex.: ramos da seguradora): o backend manda os nomes prontos.
    const rotulo = r[`${c.nome}__rotulo`];
    if (typeof rotulo === 'string') return rotulo || '—';
    return Array.isArray(v) && v.length ? v.join(', ') : '—';
  }
  if (c.tipo === 'cep' && typeof v === 'string' && v.length === 8) return `${v.slice(0, 5)}-${v.slice(5)}`;
  return String(v);
}

/**
 * Painel genérico de cadastro (Configurações): busca, filtro de situação,
 * tabela, criar, editar, desabilitar/habilitar e excluir. Tudo vem da
 * definição do backend; os botões aparecem conforme a permissão do perfil.
 *
 * `acoesExtras` acrescenta botões por linha; `abasExtras`, abas no formulário de edição (ex.: "Permissões" em Perfis e
 * Funcionários, 07/12/2026: clicar no registro já abre com as permissões ao lado).
 */
export function PainelCadastro({
  recurso,
  acoesExtras,
  abasExtras,
}: {
  recurso: string;
  acoesExtras?: (registro: Registro) => React.ReactNode;
  abasExtras?: (registro: Registro) => AbaExtra[];
}): React.JSX.Element {
  const [definicao, setDefinicao] = useState<Definicao | null>(null);
  const [pagina, setPagina] = useState<Pagina<Registro> | null>(null);
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<Situacao>('ativos');
  const [numPagina, setNumPagina] = useState(1);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  const [editando, setEditando] = useState<Registro | null | 'novo'>(null);
  const [excluindo, setExcluindo] = useState<Registro | null>(null);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let cancelado = false;
    api<Definicao>(`/api/cadastros/${recurso}/definicao`)
      .then((d) => !cancelado && setDefinicao(d))
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [recurso]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const qs = new URLSearchParams({ situacao, pagina: String(numPagina) });
      if (busca.trim()) qs.set('busca', busca.trim());
      setPagina(await api<Pagina<Registro>>(`/api/cadastros/${recurso}?${qs}`));
      setErro(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregando(false);
    }
  }, [recurso, situacao, numPagina, busca]);

  // Busca com pequeno atraso para não consultar a cada tecla.
  useEffect(() => {
    const t = setTimeout(() => void carregar(), busca ? 250 : 0);
    return () => clearTimeout(t);
  }, [carregar, busca]);

  async function alternarAtivo(r: Registro) {
    setOcupado(true);
    try {
      await api(`/api/cadastros/${recurso}/${r.id}/ativo`, { metodo: 'PATCH', corpo: { ativo: !r.ativo } });
      await carregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarExclusao() {
    if (!excluindo) return;
    setOcupado(true);
    setErroExcluir(null);
    try {
      await api(`/api/cadastros/${recurso}/${excluindo.id}`, { metodo: 'DELETE' });
      setExcluindo(null);
      await carregar();
    } catch (e) {
      setErroExcluir(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  if (!definicao) {
    return erro ? <p className="alerta alerta--erro">{erro}</p> : <p className="texto-discreto">Carregando…</p>;
  }

  const colunas = definicao.campos.filter((c) => c.listar);
  const { permissoes } = definicao;
  const nomeDe = (r: Registro) => String(r.nome ?? r.sigla ?? r.codigo ?? r.id);
  const totalPaginas = pagina ? Math.max(1, Math.ceil(pagina.total / pagina.tamanhoPagina)) : 1;

  return (
    <div className="cad">
      <div className="cad-barra">
        <input
          type="search"
          className="cad-barra__busca"
          placeholder={`Buscar em ${definicao.titulo}…`}
          aria-label={`Buscar em ${definicao.titulo}`}
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setNumPagina(1);
          }}
        />
        <select
          className="cad-barra__filtro"
          aria-label="Situação"
          value={situacao}
          onChange={(e) => {
            setSituacao(e.target.value as Situacao);
            setNumPagina(1);
          }}
        >
          <option value="ativos">Ativos</option>
          <option value="desabilitados">Desabilitados</option>
          <option value="todos">Todos</option>
        </select>
        {permissoes.incluir && (
          <button type="button" className="botao botao--primario cad-barra__novo" onClick={() => setEditando('novo')}>
            + Novo
          </button>
        )}
      </div>

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="tabela-rolante cad-tabela">
        <table className="tabela">
          <thead>
            <tr>
              {colunas.map((c) => (
                <th key={c.nome}>{c.rotulo}</th>
              ))}
              <th>Situação</th>
              <th className="cad-tabela__acoes">
                <span className="visualmente-oculto">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pagina?.itens.map((r) => (
              <tr
                key={String(r.id)}
                className={`${r.ativo === false ? 'cad-linha--desabilitada' : ''}${permissoes.editar ? ' cad-linha--clicavel' : ''}`.trim() || undefined}
                // Clicar na linha abre a edição (como a ficha do sistema antigo); os botões da linha seguem com a ação deles.
                onClick={permissoes.editar ? (e) => !(e.target as HTMLElement).closest('button, a') && setEditando(r) : undefined}
                onKeyDown={
                  permissoes.editar
                    ? (e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setEditando(r);
                        }
                      }
                    : undefined
                }
                tabIndex={permissoes.editar ? 0 : undefined}
                title={permissoes.editar ? 'Clique para editar' : undefined}
              >
                {colunas.map((c) => (
                  <td key={c.nome} className={c.tipo === 'texto_longo' ? 'cad-tabela__longo' : undefined}>
                    {exibir(c, r)}
                  </td>
                ))}
                <td>
                  <span className={`etiqueta ${r.ativo === false ? 'etiqueta--tranquilo' : 'etiqueta--ok'}`}>
                    {r.ativo === false ? 'Desabilitado' : 'Ativo'}
                  </span>
                </td>
                <td className="cad-tabela__acoes">
                  {acoesExtras?.(r)}
                  {permissoes.editar && (
                    <>
                      <button type="button" className="cad-acao" onClick={() => setEditando(r)}>
                        Editar
                      </button>
                      <button type="button" className="cad-acao" onClick={() => void alternarAtivo(r)} disabled={ocupado}>
                        {r.ativo === false ? 'Habilitar' : 'Desabilitar'}
                      </button>
                    </>
                  )}
                  {permissoes.excluir && (
                    <button
                      type="button"
                      className="cad-acao cad-acao--perigo"
                      onClick={() => {
                        setErroExcluir(null);
                        setExcluindo(r);
                      }}
                    >
                      Excluir
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {pagina && pagina.itens.length === 0 && (
              <tr>
                <td colSpan={colunas.length + 2} className="cad-vazio">
                  {busca
                    ? 'Nada encontrado com essa busca.'
                    : situacao === 'desabilitados'
                      ? 'Nenhum item desabilitado.'
                      : `Nenhum ${definicao.singular} cadastrado ainda.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="cad-rodape">
        <span className="texto-discreto">{carregando ? 'Carregando…' : `${pagina?.total ?? 0} ${pagina?.total === 1 ? 'registro' : 'registros'}`}</span>
        {totalPaginas > 1 && (
          <span className="cad-paginas">
            <button type="button" className="cad-acao" disabled={numPagina <= 1} onClick={() => setNumPagina((n) => n - 1)}>
              ‹ Anterior
            </button>
            Página {numPagina} de {totalPaginas}
            <button type="button" className="cad-acao" disabled={numPagina >= totalPaginas} onClick={() => setNumPagina((n) => n + 1)}>
              Próxima ›
            </button>
          </span>
        )}
      </div>

      {editando !== null && (
        <FormularioCadastro
          key={editando === 'novo' ? 'novo' : String(editando.id)}
          definicao={definicao}
          registro={editando === 'novo' ? null : editando}
          abasExtras={editando === 'novo' ? undefined : abasExtras?.(editando)}
          aberto
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            void carregar();
          }}
        />
      )}

      <Confirmacao
        aberto={excluindo !== null}
        titulo={`Excluir ${definicao.singular}`}
        mensagem={
          <>
            Excluir <strong>{excluindo ? nomeDe(excluindo) : ''}</strong>? Isso não pode ser desfeito. Se ele já é usado em outros cadastros, o sistema não
            deixa excluir — nesse caso, desabilite.
          </>
        }
        ocupado={ocupado}
        erro={erroExcluir}
        aoConfirmar={() => void confirmarExclusao()}
        aoCancelar={() => setExcluindo(null)}
      />
    </div>
  );
}
