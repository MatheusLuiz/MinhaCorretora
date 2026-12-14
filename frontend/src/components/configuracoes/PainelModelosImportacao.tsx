'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { Modal } from '@/components/Modal';
import { Confirmacao } from '@/components/cadastros/Confirmacao';
import { FormularioCadastro } from '@/components/cadastros/FormularioCadastro';
import type { Definicao, Pagina, Registro } from '@/components/cadastros/tipos';
import { api, mensagemDeErro } from '@/lib/api-cliente';

/**
 * Configurações › Importação › Modelos de importação (usuário, 16/11/2026: "deve ser separado por abas
 * dados (do sistema), e modelos (modelos de relatórios a serem cadastrados em forma de lista). ao clicar
 * em um item da lista ele abre uma nova modal com as informações do modelo que nem tem hoje").
 *
 * A tela lista os SISTEMAS (Quiver, Teleport). Clicar num sistema abre a janela dele com as abas:
 *   - Dados: nome e descrição do sistema (o código é fixo: é o que o importador conhece);
 *   - Modelos: os relatórios desse sistema; clicar num deles abre o formulário de sempre (cadastro
 *     genérico "modelos-importacao"), por cima.
 */

interface Sistema {
  id: number;
  /** quiver | teleport | seg_<id> (uma por seguradora, 24/11/2026) */
  codigo: string;
  nome: string;
  descricao: string | null;
  ativo: boolean;
  modelos: number;
}

const RECURSO = 'modelos-importacao';

export function PainelModelosImportacao(): React.JSX.Element {
  const [sistemas, setSistemas] = useState<Sistema[] | null>(null);
  const [definicao, setDefinicao] = useState<Definicao | null>(null);
  const [modelos, setModelos] = useState<Registro[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Sistema | null>(null);

  const carregar = useCallback(async () => {
    try {
      // Todas as páginas: com um modelo de comissão por seguradora (24/11/2026) passam de 50.
      const todosModelos = async () => {
        const itens: Registro[] = [];
        for (let pagina = 1; ; pagina++) {
          const p = await api<Pagina<Registro>>(`/api/cadastros/${RECURSO}?situacao=todos&pagina=${pagina}`);
          itens.push(...p.itens);
          if (!p.itens.length || itens.length >= p.total) return itens;
        }
      };
      const [s, m] = await Promise.all([api<{ sistemas: Sistema[] }>('/api/importacao/sistemas'), todosModelos()]);
      setSistemas(s.sistemas);
      setModelos(m);
      setErro(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, []);

  useEffect(() => {
    api<Definicao>(`/api/cadastros/${RECURSO}/definicao`)
      .then(setDefinicao)
      .catch((e) => setErro(mensagemDeErro(e)));
    const t = setTimeout(() => void carregar(), 0);
    return () => clearTimeout(t);
  }, [carregar]);

  return (
    <div className="cad">
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="tabela-rolante cad-tabela">
        <table className="tabela">
          <thead>
            <tr>
              <th>Sistema</th>
              <th>Descrição</th>
              <th className="tabela__num">Modelos</th>
            </tr>
          </thead>
          <tbody>
            {sistemas === null && (
              <tr>
                <td colSpan={3} className="cad-vazio">
                  Carregando…
                </td>
              </tr>
            )}
            {sistemas?.map((s) => (
              <tr
                key={s.id}
                className="cad-linha--clicavel"
                tabIndex={0}
                onClick={() => setAberto(s)}
                onKeyDown={(e) => e.key === 'Enter' && setAberto(s)}
                title={`Abrir ${s.nome}`}
              >
                <td>
                  <strong>{s.nome}</strong>
                </td>
                <td className="cad-tabela__longo">{s.descricao ?? '—'}</td>
                <td className="tabela__num">{s.modelos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cad-rodape">
        <span className="texto-discreto">Clique num sistema para ver os dados e os modelos de relatório.</span>
      </div>

      {aberto && definicao && (
        <JanelaSistema
          key={aberto.id}
          sistema={aberto}
          definicao={definicao}
          modelos={modelos.filter((m) => m.sistema === aberto.codigo)}
          aoFechar={() => setAberto(null)}
          aoMudar={async (s) => {
            await carregar();
            if (s) setAberto(s);
          }}
        />
      )}
    </div>
  );
}

function JanelaSistema({
  sistema,
  definicao,
  modelos,
  aoFechar,
  aoMudar,
}: {
  sistema: Sistema;
  definicao: Definicao;
  modelos: Registro[];
  aoFechar: () => void;
  /** Algo foi salvo: recarrega (e, se veio, atualiza o sistema aberto). */
  aoMudar: (sistema?: Sistema) => Promise<void>;
}): React.JSX.Element {
  const [aba, setAba] = useState<'dados' | 'modelos'>('dados');
  const [nome, setNome] = useState(sistema.nome);
  const [descricao, setDescricao] = useState(sistema.descricao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [editando, setEditando] = useState<Registro | 'novo' | null>(null);
  const [excluindo, setExcluindo] = useState<Registro | null>(null);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { permissoes } = definicao;
  const mudou = nome.trim() !== sistema.nome || descricao.trim() !== (sistema.descricao ?? '');

  // "+ Novo modelo" dentro de um sistema: o sistema já vem escolhido.
  const definicaoDoSistema: Definicao = {
    ...definicao,
    // Sistema de seguradora: o modelo novo já vem como Comissão.
    campos: definicao.campos.map((c) =>
      c.nome === 'sistema' ? { ...c, padrao: sistema.codigo } : c.nome === 'tipo' && sistema.codigo.startsWith('seg_') ? { ...c, padrao: 'comissao' } : c,
    ),
  };

  async function salvarDados(e: FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    setSalvo(false);
    try {
      await api(`/api/importacao/sistemas/${sistema.id}`, { metodo: 'PUT', corpo: { nome, descricao } });
      setSalvo(true);
      await aoMudar({ ...sistema, nome: nome.trim(), descricao: descricao.trim() || null });
    } catch (e2) {
      setErro(mensagemDeErro(e2));
    } finally {
      setSalvando(false);
    }
  }

  async function alternarAtivo(r: Registro) {
    setOcupado(true);
    try {
      await api(`/api/cadastros/${RECURSO}/${r.id}/ativo`, { metodo: 'PATCH', corpo: { ativo: !r.ativo } });
      await aoMudar();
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
      await api(`/api/cadastros/${RECURSO}/${excluindo.id}`, { metodo: 'DELETE' });
      setExcluindo(null);
      await aoMudar();
    } catch (e) {
      setErroExcluir(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Modal aberto aoFechar={aoFechar} titulo={sistema.nome} descricao="Sistema de importação" tamanho="medio">
      <div className="modal__conteudo importacao-sistema">
        <div className="cad-abas" role="tablist" aria-label={`Seções de ${sistema.nome}`}>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'dados'}
            className={`cad-aba${aba === 'dados' ? ' cad-aba--ativa' : ''}`}
            onClick={() => setAba('dados')}
          >
            Dados
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'modelos'}
            className={`cad-aba${aba === 'modelos' ? ' cad-aba--ativa' : ''}`}
            onClick={() => setAba('modelos')}
          >
            Modelos
            <span className="cad-aba__qtd">{modelos.length}</span>
          </button>
        </div>

        {erro && (
          <p className="alerta alerta--erro" role="alert">
            {erro}
          </p>
        )}

        {aba === 'dados' ? (
          <form className="cad-form" role="tabpanel" onSubmit={(e) => void salvarDados(e)}>
            <div className="cad-form__campos">
              <div className="cad-campo">
                <label htmlFor="sistema-nome">
                  Nome <span className="cad-campo__obrigatorio">*</span>
                </label>
                <input
                  id="sistema-nome"
                  value={nome}
                  onChange={(e) => {
                    setNome(e.target.value);
                    setSalvo(false);
                  }}
                  maxLength={60}
                  required
                  disabled={!permissoes.editar}
                />
              </div>
              <div className="cad-campo">
                <label htmlFor="sistema-codigo">Código</label>
                <input id="sistema-codigo" value={sistema.codigo} disabled />
                <span className="cad-campo__ajuda">Fixo: é como o importador reconhece o sistema.</span>
              </div>
              <div className="cad-campo cad-campo--largo">
                <label htmlFor="sistema-descricao">Descrição</label>
                <textarea
                  id="sistema-descricao"
                  value={descricao}
                  onChange={(e) => {
                    setDescricao(e.target.value);
                    setSalvo(false);
                  }}
                  rows={4}
                  maxLength={2000}
                  disabled={!permissoes.editar}
                />
              </div>
            </div>
            {salvo && !mudou && (
              <p className="alerta alerta--sucesso" role="status">
                Dados do sistema salvos.
              </p>
            )}
            {permissoes.editar && (
              <div className="cad-acoes-form">
                <button type="submit" className="botao botao--primario" disabled={salvando || !mudou || !nome.trim()}>
                  {salvando ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            )}
          </form>
        ) : (
          <div role="tabpanel" className="importacao-sistema__modelos">
            <div className="tabela-rolante cad-tabela">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Modelo</th>
                    <th>Coluna que identifica</th>
                    <th>Situação</th>
                    <th className="cad-tabela__acoes">
                      <span className="visualmente-oculto">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {modelos.length === 0 && (
                    <tr>
                      <td colSpan={4} className="cad-vazio">
                        Nenhum modelo de relatório do {sistema.nome} ainda.
                      </td>
                    </tr>
                  )}
                  {modelos.map((m) => (
                    <tr
                      key={String(m.id)}
                      className={`cad-linha--clicavel${m.ativo === false ? ' cad-linha--desabilitada' : ''}`}
                      tabIndex={0}
                      onClick={() => setEditando(m)}
                      onKeyDown={(e) => e.key === 'Enter' && setEditando(m)}
                      title="Abrir o modelo"
                    >
                      <td>
                        <strong>{String(m.nome ?? '')}</strong>
                      </td>
                      <td>{m.coluna_chave ? String(m.coluna_chave) : <span className="texto-discreto">a definir (1º relatório)</span>}</td>
                      <td>
                        <span className={`etiqueta ${m.ativo === false ? 'etiqueta--tranquilo' : 'etiqueta--ok'}`}>
                          {m.ativo === false ? 'Desabilitado' : 'Ativo'}
                        </span>
                      </td>
                      <td className="cad-tabela__acoes" onClick={(e) => e.stopPropagation()}>
                        {permissoes.editar && (
                          <button type="button" className="cad-acao" onClick={() => void alternarAtivo(m)} disabled={ocupado}>
                            {m.ativo === false ? 'Habilitar' : 'Desabilitar'}
                          </button>
                        )}
                        {permissoes.excluir && (
                          <button
                            type="button"
                            className="cad-acao cad-acao--perigo"
                            onClick={() => {
                              setErroExcluir(null);
                              setExcluindo(m);
                            }}
                            disabled={ocupado}
                          >
                            Excluir
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {permissoes.incluir && (
              <div className="cad-acoes-form">
                <button type="button" className="botao botao--primario" onClick={() => setEditando('novo')}>
                  + Novo modelo
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {editando !== null && (
        <FormularioCadastro
          key={editando === 'novo' ? 'novo' : String(editando.id)}
          definicao={definicaoDoSistema}
          registro={editando === 'novo' ? null : editando}
          aberto
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            void aoMudar();
          }}
        />
      )}

      <Confirmacao
        aberto={excluindo !== null}
        titulo="Excluir modelo"
        mensagem={
          <>
            Excluir <strong>{excluindo ? String(excluindo.nome ?? '') : ''}</strong>? Isso não pode ser desfeito. Para só parar de usar, desabilite.
          </>
        }
        ocupado={ocupado}
        erro={erroExcluir}
        aoConfirmar={() => void confirmarExclusao()}
        aoCancelar={() => setExcluindo(null)}
      />
    </Modal>
  );
}
