'use client';

import { useEffect, useMemo, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';

export type Acao = 'visualizar' | 'incluir' | 'editar' | 'excluir';
type Valores = Record<Acao, boolean>;

/** Uma tela na árvore (resposta de /api/perfis/:id/permissoes e /api/usuarios/:id/permissoes). */
export interface LinhaArvore extends Valores {
  telaId: number;
  codigo: string;
  nome: string;
  grupo: string;
  /** Só no usuário: o que o perfil dele já dá (fica travado em Sim). */
  doPerfil?: Valores;
}

const ROTULO: Record<Acao, string> = {
  visualizar: 'Visualizar',
  incluir: 'Criar',
  editar: 'Editar',
  excluir: 'Excluir',
};
const ACOES: Acao[] = ['visualizar', 'incluir', 'editar', 'excluir'];

/** Marca/desmarca uma ação: qualquer ação liga o visualizar; tirar o visualizar tira tudo. */
function aplicar(l: LinhaArvore, acao: Acao, valor: boolean): LinhaArvore {
  const n = { ...l, [acao]: valor };
  if (acao !== 'visualizar' && valor) n.visualizar = true;
  if (acao === 'visualizar' && !valor) Object.assign(n, { incluir: false, editar: false, excluir: false });
  return n;
}

const liberado = (l: LinhaArvore, a: Acao) => l[a] || l.doPerfil?.[a] === true;

/**
 * Permissões em ÁRVORE (usuário, 07/12/2026, no molde do print do sistema antigo): módulos e itens à esquerda (✓ =
 * disponível); à direita, "Opção disponível" com Sim/Não de Visualizar, Criar, Editar e Excluir do item selecionado.
 * Excluir: só o administrador libera (para os outros fica travado). Nada é gravado até "Salvar permissões".
 * Fica na aba Permissões do perfil e do usuário.
 */
export function EditorPermissoes({
  endereco,
  editavel,
  podeExcluir,
  aviso,
}: {
  /** GET carrega, PUT grava ({ permissoes }). */
  endereco: string;
  editavel: boolean;
  /** Quem está editando é administrador: só ele mexe no Excluir. */
  podeExcluir: boolean;
  aviso?: React.ReactNode;
}): React.JSX.Element {
  const [linhas, setLinhas] = useState<LinhaArvore[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [selecionada, setSelecionada] = useState<number | null>(null);
  const [fechados, setFechados] = useState<Set<string>>(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);

  useEffect(() => {
    api<{ telas: LinhaArvore[] }>(endereco)
      .then((r) => {
        setLinhas(r.telas);
        setSelecionada(r.telas[0]?.telaId ?? null);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [endereco]);

  const grupos = useMemo(() => {
    const m = new Map<string, LinhaArvore[]>();
    for (const l of linhas ?? []) m.set(l.grupo, [...(m.get(l.grupo) ?? []), l]);
    return [...m.entries()];
  }, [linhas]);

  const atual = linhas?.find((l) => l.telaId === selecionada) ?? null;
  const travada = (l: LinhaArvore, a: Acao) => !editavel || l.doPerfil?.[a] === true || (a === 'excluir' && !podeExcluir);

  function mudar(fn: (ls: LinhaArvore[]) => LinhaArvore[]) {
    setMensagem(null);
    setLinhas((ls) => (ls ? fn(ls) : ls));
  }

  function marcarTudo(valor: boolean) {
    mudar((ls) => ls.map((l) => ({ ...l, ...Object.fromEntries(ACOES.map((a) => [a, travada(l, a) && a === 'excluir' ? l.excluir : valor && l.doPerfil?.[a] !== true])) })));
  }

  async function salvar() {
    if (!linhas) return;
    setErro(null);
    setOcupado(true);
    try {
      await api(endereco, { metodo: 'PUT', corpo: { permissoes: linhas } });
      setMensagem('Permissões salvas.');
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  function alternarGrupo(g: string) {
    setFechados((f) => {
      const n = new Set(f);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      return n;
    });
  }

  return (
    <div className="cad-matriz cad-matriz--embutida">
      {!linhas && !erro && <p className="texto-discreto">Carregando…</p>}
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      {aviso}
      {linhas && (
        <>
          <div className="arv">
            <ul className="arv__arvore" aria-label="Módulos e itens">
              {grupos.map(([g, itens]) => {
                const aberto = !fechados.has(g);
                const marcados = itens.filter((l) => liberado(l, 'visualizar')).length;
                return (
                  <li key={g}>
                    <button type="button" className="arv__grupo" aria-expanded={aberto} onClick={() => alternarGrupo(g)}>
                      <span aria-hidden="true">{aberto ? '▾' : '▸'}</span> {g}
                      <span className="arv__conta">
                        {marcados}/{itens.length}
                      </span>
                    </button>
                    {aberto && (
                      <ul>
                        {itens.map((l) => {
                          const ve = liberado(l, 'visualizar');
                          const extra = l.doPerfil && ACOES.some((a) => l[a] && !l.doPerfil![a]);
                          return (
                            <li key={l.telaId}>
                              <button
                                type="button"
                                className={`arv__item${l.telaId === selecionada ? ' arv__item--atual' : ''}`}
                                aria-current={l.telaId === selecionada ? 'true' : undefined}
                                onClick={() => setSelecionada(l.telaId)}
                              >
                                <span className={`arv__marca${ve ? ' arv__marca--sim' : ''}`} aria-label={ve ? 'disponível' : 'não disponível'}>
                                  {ve ? '✓' : ''}
                                </span>
                                {l.nome}
                                {extra && <span className="etiqueta etiqueta--ok arv__extra">extra</span>}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>

            {atual && (
              <fieldset className="arv__caixa arv__acoes">
                <legend>Opção disponível</legend>
                {ACOES.map((a) => {
                  const peloPerfil = atual.doPerfil?.[a] === true;
                  const sim = atual[a] || peloPerfil;
                  return (
                    <div className="arv__acao" key={a} role="radiogroup" aria-label={`${ROTULO[a]} em ${atual.nome}`}>
                      <span>{ROTULO[a]}</span>
                      <label>
                        <input
                          type="radio"
                          name={`acao-${a}`}
                          checked={sim}
                          disabled={travada(atual, a)}
                          onChange={() => mudar((ls) => ls.map((l) => (l.telaId === atual.telaId ? aplicar(l, a, true) : l)))}
                        />
                        Sim
                      </label>
                      <label>
                        <input
                          type="radio"
                          name={`acao-${a}`}
                          checked={!sim}
                          disabled={travada(atual, a)}
                          onChange={() => mudar((ls) => ls.map((l) => (l.telaId === atual.telaId ? aplicar(l, a, false) : l)))}
                        />
                        Não
                      </label>
                      {peloPerfil ? (
                        <span className="texto-discreto arv__perfil">pelo perfil</span>
                      ) : (
                        a === 'excluir' && !podeExcluir && <span className="texto-discreto arv__perfil">só o administrador libera</span>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            )}
          </div>

          <div className="cad-acoes-form cad-matriz__rodape">
            {mensagem && <span className="cad-salvo">{mensagem}</span>}
            {editavel && (
              <>
                <button type="button" className="cad-acao" onClick={() => marcarTudo(true)}>
                  Marcar tudo
                </button>
                <button type="button" className="cad-acao" onClick={() => marcarTudo(false)}>
                  Desmarcar tudo
                </button>
                <button type="button" className="botao botao--primario" onClick={() => void salvar()} disabled={ocupado}>
                  Salvar permissões
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
