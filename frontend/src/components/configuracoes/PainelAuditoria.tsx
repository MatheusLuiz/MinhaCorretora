'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarDataHoraSegundos } from '@/lib/formatos';

interface Alteracao {
  id: string;
  schema: string;
  tabela: string;
  registro_id: string | null;
  acao: 'INSERT' | 'UPDATE' | 'DELETE';
  dados_antes: Record<string, unknown> | null;
  dados_depois: Record<string, unknown> | null;
  campos_alterados: string[] | null;
  usuario: string;
  ip: string | null;
  data_hora: string;
}

interface Acesso {
  id: string;
  usuario_id: string | null;
  email: string | null;
  evento: 'login' | 'logout' | 'falha_login' | 'acesso_negado';
  ip: string | null;
  user_agent: string | null;
  detalhe: string | null;
  data_hora: string;
}

const ACAO: Record<string, string> = { INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Excluiu' };
const EVENTO: Record<string, string> = { login: 'Entrou', logout: 'Saiu', falha_login: 'Falha de login', acesso_negado: 'Acesso negado' };

const valor = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/**
 * Configurações › Auditoria. SOMENTE CONSULTA: logs não podem ser alterados
 * nem excluídos (o banco não deixa — é o que torna a auditoria confiável).
 */
export function PainelAuditoria({ tipo }: { tipo: 'alteracoes' | 'acessos' }): React.JSX.Element {
  const [tabelas, setTabelas] = useState<string[]>([]);
  const [filtro, setFiltro] = useState({ tabela: '', usuario: '', acao: '', evento: '', busca: '', de: '', ate: '' });
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<{ itens: (Alteracao | Acesso)[]; total: number; tamanhoPagina: number } | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (tipo === 'alteracoes')
      api<string[]>('/api/auditoria/tabelas')
        .then(setTabelas)
        .catch(() => {});
  }, [tipo]);

  const carregar = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ pagina: String(pagina) });
      for (const [k, v] of Object.entries(filtro)) if (v) qs.set(k, v);
      setDados(await api(`/api/auditoria/${tipo}?${qs}`));
      setErro(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, [tipo, filtro, pagina]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);

  const mudar = (campo: keyof typeof filtro, v: string) => {
    setFiltro((f) => ({ ...f, [campo]: v }));
    setPagina(1);
  };
  const totalPaginas = dados ? Math.max(1, Math.ceil(dados.total / dados.tamanhoPagina)) : 1;

  return (
    <div className="cad">
      <p className="alerta alerta--aviso cad-aviso">Somente consulta: registros de auditoria não podem ser alterados nem excluídos.</p>

      <div className="cad-barra cad-barra--filtros">
        {tipo === 'alteracoes' ? (
          <>
            <select className="cad-barra__filtro" aria-label="Tabela" value={filtro.tabela} onChange={(e) => mudar('tabela', e.target.value)}>
              <option value="">Todas as tabelas</option>
              {tabelas.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select className="cad-barra__filtro" aria-label="Ação" value={filtro.acao} onChange={(e) => mudar('acao', e.target.value)}>
              <option value="">Todas as ações</option>
              <option value="INSERT">Criou</option>
              <option value="UPDATE">Alterou</option>
              <option value="DELETE">Excluiu</option>
            </select>
            <input
              type="search"
              className="cad-barra__busca"
              placeholder="Usuário (nome ou e-mail)…"
              aria-label="Usuário"
              value={filtro.usuario}
              onChange={(e) => mudar('usuario', e.target.value)}
            />
          </>
        ) : (
          <>
            <select className="cad-barra__filtro" aria-label="Evento" value={filtro.evento} onChange={(e) => mudar('evento', e.target.value)}>
              <option value="">Todos os eventos</option>
              {Object.entries(EVENTO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input
              type="search"
              className="cad-barra__busca"
              placeholder="E-mail…"
              aria-label="E-mail"
              value={filtro.busca}
              onChange={(e) => mudar('busca', e.target.value)}
            />
          </>
        )}
        <input type="date" className="cad-barra__data" aria-label="De" value={filtro.de} onChange={(e) => mudar('de', e.target.value)} />
        <input type="date" className="cad-barra__data" aria-label="Até" value={filtro.ate} onChange={(e) => mudar('ate', e.target.value)} />
      </div>

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="tabela-rolante cad-tabela">
        <table className="tabela">
          <thead>
            {tipo === 'alteracoes' ? (
              <tr>
                <th>Quando</th>
                <th>Quem</th>
                <th>Ação</th>
                <th>Tabela</th>
                <th>Registro</th>
                <th>Campos</th>
              </tr>
            ) : (
              <tr>
                <th>Quando</th>
                <th>Evento</th>
                <th>E-mail</th>
                <th>IP</th>
                <th>Detalhe</th>
              </tr>
            )}
          </thead>
          <tbody>
            {tipo === 'alteracoes' &&
              (dados?.itens as Alteracao[] | undefined)?.map((a) => (
                <Fragment key={a.id}>
                  <tr className="cad-linha--clicavel" onClick={() => setAberto(aberto === a.id ? null : a.id)} aria-expanded={aberto === a.id}>
                    <td>{formatarDataHoraSegundos(a.data_hora)}</td>
                    <td>{a.usuario}</td>
                    <td>{ACAO[a.acao]}</td>
                    <td className="tabela__mono">{a.tabela}</td>
                    <td className="tabela__mono">{a.registro_id ?? '—'}</td>
                    <td className="cad-tabela__longo">{a.campos_alterados?.join(', ') ?? (a.acao === 'INSERT' ? 'registro novo' : 'registro inteiro')}</td>
                  </tr>
                  {aberto === a.id && (
                    <tr className="cad-detalhe">
                      <td colSpan={6}>
                        <table className="tabela cad-diff">
                          <thead>
                            <tr>
                              <th>Campo</th>
                              <th>Antes</th>
                              <th>Depois</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Object.keys({ ...(a.dados_antes ?? {}), ...(a.dados_depois ?? {}) })
                              .filter((k) => a.acao !== 'UPDATE' || a.campos_alterados?.includes(k))
                              .map((k) => (
                                <tr key={k}>
                                  <td className="tabela__mono">{k}</td>
                                  <td>{valor(a.dados_antes?.[k])}</td>
                                  <td>{valor(a.dados_depois?.[k])}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                        {a.ip && <small className="texto-discreto">IP: {a.ip}</small>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            {tipo === 'acessos' &&
              (dados?.itens as Acesso[] | undefined)?.map((a) => (
                <tr key={a.id}>
                  <td>{formatarDataHoraSegundos(a.data_hora)}</td>
                  <td>
                    <span className={`etiqueta ${a.evento === 'login' || a.evento === 'logout' ? 'etiqueta--tranquilo' : 'etiqueta--atencao'}`}>
                      {EVENTO[a.evento]}
                    </span>
                  </td>
                  <td>{a.email ?? '—'}</td>
                  <td className="tabela__mono">{a.ip ?? '—'}</td>
                  <td className="cad-tabela__longo">{a.detalhe ?? '—'}</td>
                </tr>
              ))}
            {dados && dados.itens.length === 0 && (
              <tr>
                <td colSpan={6} className="cad-vazio">
                  Nenhum registro com esses filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="cad-rodape">
        <span className="texto-discreto">
          {dados?.total ?? 0} {dados?.total === 1 ? 'registro' : 'registros'}
          {tipo === 'alteracoes' && ' · clique numa linha para ver o antes e o depois'}
        </span>
        {totalPaginas > 1 && (
          <span className="cad-paginas">
            <button type="button" className="cad-acao" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
              ‹ Anterior
            </button>
            Página {pagina} de {totalPaginas}
            <button type="button" className="cad-acao" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>
              Próxima ›
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
