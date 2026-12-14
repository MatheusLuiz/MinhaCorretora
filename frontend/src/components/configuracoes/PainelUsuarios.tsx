'use client';

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';

import { Confirmacao } from '@/components/cadastros/Confirmacao';
import { EditorPermissoes } from '@/components/configuracoes/ArvorePermissoes';
import { EditorCartoesInicio } from '@/components/configuracoes/EditorCartoesInicio';
import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { usePermissaoTela, useSouAdministrador } from '@/lib/permissoes-cliente';
import { DicasSenha } from '@/components/DicasSenha';
import { erroDaSenha, gerarSenha } from '@/lib/regra-senha';

interface Usuario {
  id: string;
  nome: string;
  email: string;
  ativo: boolean;
  perfilId: number | null;
  setorId: number | null;
  perfil: string | null;
  setor: string | null;
  /** Senha provisória: criada ou redefinida pelo administrador e ainda não trocada pelo usuário. */
  senhaProvisoria: boolean;
}

type Opcao = { id: number; rotulo: string };
type Situacao = 'ativos' | 'desabilitados' | 'todos';
type Aba = 'cadastro' | 'permissoes' | 'inicio';

/**
 * Configurações › Acessos › Usuários.
 * Criar (com senha provisória), editar nome/e-mail/perfil/setor, redefinir senha,
 * desabilitar (encerra as sessões na hora) e excluir. Ninguém desabilita, exclui
 * ou troca o perfil de si mesmo (o backend bloqueia). "Permissões" (só o perfil Administrador, 07/12/2026): liberações
 * extras deste usuário, além do perfil.
 */
export function PainelUsuarios(): React.JSX.Element {
  const permissao = usePermissaoTela('usuario');
  const souAdministrador = useSouAdministrador();
  const [itens, setItens] = useState<Usuario[]>([]);
  const [eu, setEu] = useState<string>('');
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<Situacao>('ativos');
  const [erro, setErro] = useState<string | null>(null);
  const [perfis, setPerfis] = useState<Opcao[]>([]);
  const [setores, setSetores] = useState<Opcao[]>([]);

  const [formulario, setFormulario] = useState<Usuario | 'novo' | null>(null);
  const [senhaDe, setSenhaDe] = useState<Usuario | null>(null);
  const [excluindo, setExcluindo] = useState<Usuario | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ situacao });
      if (busca.trim()) qs.set('busca', busca.trim());
      const r = await api<{ eu: string; itens: Usuario[] }>(`/api/usuarios?${qs}`);
      setItens(r.itens);
      setEu(r.eu);
      setErro(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, [busca, situacao]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), busca ? 250 : 0);
    return () => clearTimeout(t);
  }, [carregar, busca]);

  useEffect(() => {
    Promise.all([api<Opcao[]>('/api/cadastros/perfis/opcoes'), api<Opcao[]>('/api/cadastros/setores/opcoes')])
      .then(([p, s]) => {
        setPerfis(p);
        setSetores(s);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  async function alternarAtivo(u: Usuario) {
    setOcupado(true);
    try {
      await api(`/api/usuarios/${u.id}/ativo`, { metodo: 'PATCH', corpo: { ativo: !u.ativo } });
      await carregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (!excluindo) return;
    setOcupado(true);
    setErroAcao(null);
    try {
      await api(`/api/usuarios/${excluindo.id}`, { metodo: 'DELETE' });
      setExcluindo(null);
      await carregar();
    } catch (e) {
      setErroAcao(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  if (!permissao) return <p className="texto-discreto">Carregando…</p>;
  const podeAbrir = permissao.editar || souAdministrador;

  return (
    <div className="cad">
      <div className="cad-barra">
        <input
          type="search"
          className="cad-barra__busca"
          placeholder="Buscar por nome ou e-mail…"
          aria-label="Buscar usuários"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <select className="cad-barra__filtro" aria-label="Situação" value={situacao} onChange={(e) => setSituacao(e.target.value as Situacao)}>
          <option value="ativos">Ativos</option>
          <option value="desabilitados">Desabilitados</option>
          <option value="todos">Todos</option>
        </select>
        {permissao.incluir && (
          <button type="button" className="botao botao--primario cad-barra__novo" onClick={() => setFormulario('novo')}>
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
              <th>Nome</th>
              <th>E-mail</th>
              <th>Perfil</th>
              <th>Setor</th>
              <th>Senha</th>
              <th>Situação</th>
              <th className="cad-tabela__acoes">
                <span className="visualmente-oculto">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {itens.map((u) => (
              <tr
                key={u.id}
                className={`${u.ativo ? '' : 'cad-linha--desabilitada'}${podeAbrir ? ' cad-linha--clicavel' : ''}`.trim() || undefined}
                // Clicar no usuário abre Cadastro | Permissões (07/12/2026); os botões da linha seguem com a ação deles.
                onClick={podeAbrir ? (e) => !(e.target as HTMLElement).closest('button, a') && setFormulario(u) : undefined}
                onKeyDown={
                  podeAbrir
                    ? (e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setFormulario(u);
                        }
                      }
                    : undefined
                }
                tabIndex={podeAbrir ? 0 : undefined}
                title={podeAbrir ? 'Clique para abrir' : undefined}
              >
                <td>
                  {u.nome}
                  {u.id === eu && <span className="etiqueta etiqueta--tranquilo cad-voce">você</span>}
                </td>
                <td>{u.email}</td>
                <td>{u.perfil ?? <span className="texto-discreto">sem perfil</span>}</td>
                <td>{u.setor ?? '—'}</td>
                <td>
                  <span
                    className={`etiqueta ${u.senhaProvisoria ? 'etiqueta--atencao' : 'etiqueta--tranquilo'}`}
                    title={
                      u.senhaProvisoria
                        ? 'Ainda não trocou a senha provisória: no próximo login o sistema pede a troca'
                        : 'O usuário já definiu a própria senha'
                    }
                  >
                    {u.senhaProvisoria ? 'Provisória' : 'Definida'}
                  </span>
                </td>
                <td>
                  <span className={`etiqueta ${u.ativo ? 'etiqueta--ok' : 'etiqueta--tranquilo'}`}>{u.ativo ? 'Ativo' : 'Desabilitado'}</span>
                </td>
                <td className="cad-tabela__acoes">
                  {permissao.editar && (
                    <>
                      <button type="button" className="cad-acao" onClick={() => setFormulario(u)}>
                        Editar
                      </button>
                      <button type="button" className="cad-acao" onClick={() => setSenhaDe(u)}>
                        Senha
                      </button>
                      {u.id !== eu && (
                        <button type="button" className="cad-acao" onClick={() => void alternarAtivo(u)} disabled={ocupado}>
                          {u.ativo ? 'Desabilitar' : 'Habilitar'}
                        </button>
                      )}
                    </>
                  )}
                  {permissao.excluir && u.id !== eu && (
                    <button
                      type="button"
                      className="cad-acao cad-acao--perigo"
                      onClick={() => {
                        setErroAcao(null);
                        setExcluindo(u);
                      }}
                    >
                      Excluir
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {itens.length === 0 && (
              <tr>
                <td colSpan={7} className="cad-vazio">
                  Nenhum usuário encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {formulario !== null && (
        <FormularioUsuario
          usuario={formulario === 'novo' ? null : formulario}
          ehVoce={formulario !== 'novo' && formulario.id === eu}
          podeEditar={formulario === 'novo' || permissao.editar}
          permissoes={
            formulario !== 'novo' && souAdministrador ? (
              <EditorPermissoes
                endereco={`/api/usuarios/${formulario.id}/permissoes`}
                editavel
                podeExcluir
                aviso={
                  <p className="texto-discreto">
                    O que vem do perfil {formulario.perfil ? `(${formulario.perfil}) ` : ''}fica travado. Aqui você libera itens a mais só para este usuário.
                  </p>
                }
              />
            ) : undefined
          }
          inicio={
            formulario !== 'novo' && souAdministrador ? (
              <EditorCartoesInicio
                endereco={`/api/usuarios/${formulario.id}/inicio`}
                editavel
                aviso={
                  <p className="texto-discreto">
                    Os cards do perfil {formulario.perfil ? `(${formulario.perfil}) ` : ''}ficam travados. Aqui você põe cards a mais só para este usuário.
                  </p>
                }
              />
            ) : undefined
          }
          perfis={perfis}
          setores={setores}
          aoFechar={() => setFormulario(null)}
          aoSenhaRedefinida={() => void carregar()}
          aoSalvar={() => {
            setFormulario(null);
            void carregar();
          }}
        />
      )}

      {senhaDe && <FormularioSenha usuario={senhaDe} aoFechar={() => setSenhaDe(null)} aoRedefinir={() => void carregar()} />}

      <Confirmacao
        aberto={excluindo !== null}
        titulo="Excluir usuário"
        mensagem={
          <>
            Excluir <strong>{excluindo?.nome}</strong> ({excluindo?.email})? Isso não pode ser desfeito. Se ele tem apólices ou cotações, o sistema não deixa
            excluir — desabilite.
          </>
        }
        ocupado={ocupado}
        erro={erroAcao}
        aoConfirmar={() => void excluir()}
        aoCancelar={() => setExcluindo(null)}
      />
    </div>
  );
}

function FormularioUsuario({
  usuario,
  ehVoce,
  perfis,
  setores,
  aoFechar,
  aoSalvar,
  podeEditar,
  permissoes,
  inicio,
  aoSenhaRedefinida,
}: {
  usuario: Usuario | null;
  ehVoce: boolean;
  /** Pode alterar o cadastro (usuario:editar). Sem isso, o administrador vê só a aba Permissões. */
  podeEditar: boolean;
  /** Aba Permissões (só administrador, ao editar). */
  permissoes?: React.ReactNode;
  /** Aba Início: cards a mais no Início do usuário (só administrador, ao editar; 09/12/2026). */
  inicio?: React.ReactNode;
  /** Depois de redefinir a senha na seção Senha do cadastro (recarrega a lista). */
  aoSenhaRedefinida: () => void;
  perfis: Opcao[];
  setores: Opcao[];
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const id = useId();
  const [nome, setNome] = useState(usuario?.nome ?? '');
  const [email, setEmail] = useState(usuario?.email ?? '');
  const [perfilId, setPerfilId] = useState(usuario?.perfilId ? String(usuario.perfilId) : '');
  const [setorId, setSetorId] = useState(usuario?.setorId ? String(usuario.setorId) : '');
  const [senha, setSenha] = useState(() => (usuario ? '' : gerarSenha()));
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [criado, setCriado] = useState(false);
  // Ao abrir um usuário: Cadastro | Permissões (Permissões só para o administrador). A senha fica dentro do Cadastro
  // (usuário, 07/12/2026: "deve ficar dentro da opção de cadastro").
  const abas = usuario
    ? ([podeEditar && ['cadastro', 'Cadastro'], permissoes && ['permissoes', 'Permissões'], inicio && ['inicio', 'Início']].filter(Boolean) as [Aba, string][])
    : [];
  const [aba, setAba] = useState<Aba>(abas[0]?.[0] ?? 'cadastro');
  const comAbas = abas.length > 1 || (abas.length === 1 && abas[0]![0] !== 'cadastro');

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    const fora = usuario ? null : erroDaSenha(senha);
    if (fora) {
      setErro(fora);
      setSalvando(false);
      return;
    }
    try {
      const corpo = { nome, email, perfilId: perfilId || null, setorId: setorId || null };
      if (usuario) {
        await api(`/api/usuarios/${usuario.id}`, { metodo: 'PUT', corpo });
        aoSalvar();
      } else {
        await api('/api/usuarios', { metodo: 'POST', corpo: { ...corpo, senha } });
        setCriado(true); // mostra a senha provisória antes de fechar
      }
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setSalvando(false);
    }
  }

  if (criado) {
    return (
      <Modal aberto aoFechar={aoSalvar} titulo="Usuário criado" tamanho="pequeno">
        <div className="modal__conteudo">
          <p>
            Passe para <strong>{nome}</strong> o e-mail e a senha provisória abaixo. Ela não será mostrada de novo. No primeiro acesso o sistema pede para ele
            criar a própria senha.
          </p>
          <p className="cad-senha">
            <span>{email}</span>
            <code>{senha}</code>
          </p>
          <div className="cad-acoes-form">
            <button type="button" className="botao botao--discreto" onClick={() => void navigator.clipboard?.writeText(senha)}>
              Copiar senha
            </button>
            <button type="button" className="botao botao--primario" onClick={aoSalvar}>
              Concluir
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={usuario ? usuario.nome : 'Novo usuário'}
      descricao={usuario ? `${usuario.email}${usuario.perfil ? ` — perfil ${usuario.perfil}` : ''}` : undefined}
      tamanho={comAbas ? 'largo' : 'medio'}
    >
      <div className={comAbas ? 'cad-form' : undefined}>
        {comAbas && (
          <>
            <div className="cad-abas" role="tablist" aria-label="Seções do usuário">
              {abas.map(([chave, rotulo]) => (
                <button
                  key={chave}
                  type="button"
                  role="tab"
                  aria-selected={aba === chave}
                  className={`cad-aba${aba === chave ? ' cad-aba--ativa' : ''}`}
                  onClick={() => setAba(chave)}
                >
                  {rotulo}
                </button>
              ))}
            </div>
            {/* Montada mesmo escondida: trocar de aba não perde o que foi marcado e não salvo. */}
            <div role="tabpanel" hidden={aba !== 'permissoes'}>
              {permissoes}
            </div>
            <div role="tabpanel" hidden={aba !== 'inicio'}>
              {inicio}
            </div>
          </>
        )}
        <form className={comAbas ? 'cad-form__corpo' : 'cad-form'} hidden={comAbas && aba !== 'cadastro'} onSubmit={(e) => void enviar(e)}>
          <h3 className="cad-secao__titulo">Dados do usuário</h3>
          <div className="cad-form__campos">
            <div className="cad-campo">
              <label htmlFor={`${id}-nome`}>Nome *</label>
              <input id={`${id}-nome`} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} required autoComplete="off" />
            </div>
            <div className="cad-campo">
              <label htmlFor={`${id}-email`}>E-mail *</label>
              <input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required autoComplete="off" />
            </div>
            <div className="cad-campo">
              <label htmlFor={`${id}-perfil`}>Perfil</label>
              <select id={`${id}-perfil`} value={perfilId} onChange={(e) => setPerfilId(e.target.value)} disabled={ehVoce}>
                <option value="">— sem perfil (sem acesso) —</option>
                {perfis.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.rotulo}
                  </option>
                ))}
              </select>
              {ehVoce && <small className="cad-campo__ajuda">Você não pode trocar o seu próprio perfil.</small>}
            </div>
            <div className="cad-campo">
              <label htmlFor={`${id}-setor`}>Setor</label>
              <select id={`${id}-setor`} value={setorId} onChange={(e) => setSetorId(e.target.value)}>
                <option value="">— nenhum —</option>
                {setores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rotulo}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <h3 className="cad-secao__titulo">Senha</h3>
          {usuario ? (
            <SecaoSenha usuario={usuario} aoRedefinir={aoSenhaRedefinida} />
          ) : (
            <div className="cad-campo">
              <label htmlFor={`${id}-senha`}>Senha provisória *</label>
              <div className="cad-linha-campo">
                <input id={`${id}-senha`} value={senha} onChange={(e) => setSenha(e.target.value)} minLength={12} maxLength={128} required autoComplete="off" />
                <button type="button" className="botao botao--discreto" onClick={() => setSenha(gerarSenha())}>
                  Gerar outra
                </button>
              </div>
              <DicasSenha senha={senha} />
              <small className="cad-campo__ajuda">Você vai ver a senha de novo ao salvar, para repassar ao usuário.</small>
            </div>
          )}
          {erro && (
            <p className="alerta alerta--erro" role="alert">
              {erro}
            </p>
          )}
          <div className="cad-acoes-form">
            <button type="button" className="botao botao--discreto" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="botao botao--primario" disabled={salvando}>
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

/**
 * Seção Senha do Cadastro do usuário (usuário, 07/12/2026): mostra se a senha é provisória ou definida e redefine ali
 * mesmo, sem outro formulário (está dentro do form do cadastro: os botões são type="button").
 */
function SecaoSenha({ usuario, aoRedefinir }: { usuario: Usuario; aoRedefinir: () => void }) {
  const id = useId();
  const [provisoria, setProvisoria] = useState(usuario.senhaProvisoria);
  const [aberta, setAberta] = useState(false);
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [feita, setFeita] = useState<string | null>(null);

  async function redefinir() {
    setErro(null);
    const fora = erroDaSenha(senha);
    if (fora) {
      setErro(fora);
      return;
    }
    setSalvando(true);
    try {
      await api(`/api/usuarios/${usuario.id}/senha`, { metodo: 'POST', corpo: { senha } });
      setFeita(senha);
      setProvisoria(true);
      setAberta(false);
      aoRedefinir();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="cad-senha-status">
      <div className="cad-senha-status__linha">
        <span className={`etiqueta ${provisoria ? 'etiqueta--atencao' : 'etiqueta--tranquilo'}`}>{provisoria ? 'Provisória' : 'Definida'}</span>
        <span className="cad-senha-status__texto">
          {provisoria ? 'O usuário ainda não criou a própria senha: no próximo login o sistema pede a troca.' : 'O usuário já criou a própria senha.'}
        </span>
        {!aberta && (
          <button
            type="button"
            className="botao botao--discreto"
            onClick={() => {
              setAberta(true);
              setFeita(null);
              setSenha(gerarSenha());
            }}
          >
            Redefinir senha
          </button>
        )}
      </div>
      {aberta && (
        <div className="cad-campo">
          <label htmlFor={`${id}-nova`}>Nova senha provisória</label>
          <div className="cad-linha-campo">
            <input id={`${id}-nova`} value={senha} onChange={(e) => setSenha(e.target.value)} maxLength={128} autoComplete="off" />
            <button type="button" className="botao botao--discreto" onClick={() => setSenha(gerarSenha())}>
              Gerar
            </button>
            <button type="button" className="botao botao--discreto" onClick={() => setAberta(false)} disabled={salvando}>
              Cancelar
            </button>
            <button type="button" className="botao botao--primario" onClick={() => void redefinir()} disabled={salvando}>
              {salvando ? 'Redefinindo…' : 'Confirmar'}
            </button>
          </div>
          <DicasSenha senha={senha} />
          <small className="cad-campo__ajuda">As sessões abertas do usuário são encerradas e, no próximo login, ele cria a própria senha.</small>
        </div>
      )}
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      {feita && (
        <div className="cad-senha">
          <span>Senha redefinida. Repasse ao usuário:</span>
          <div className="cad-linha-campo">
            <code>{feita}</code>
            <button type="button" className="botao botao--discreto" onClick={() => void navigator.clipboard?.writeText(feita)}>
              Copiar senha
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Botão "Senha" da linha: a redefinição numa janela própria. */
function FormularioSenha({ usuario, aoFechar, aoRedefinir }: { usuario: Usuario; aoFechar: () => void; aoRedefinir: () => void }) {
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Redefinir senha" descricao={`${usuario.nome} — ${usuario.email}`} tamanho="pequeno">
      <PainelSenha usuario={usuario} aoFechar={aoFechar} aoRedefinir={aoRedefinir} />
    </Modal>
  );
}

/**
 * Redefinir a senha do usuário pelo botão "Senha" da linha (07/12/2026). Gera uma senha
 * PROVISÓRIA: as sessões dele são encerradas e no próximo login o sistema obriga a trocar.
 */
function PainelSenha({ usuario, aoFechar, aoRedefinir }: { usuario: Usuario; aoFechar: () => void; aoRedefinir: () => void }) {
  const id = useId();
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [feito, setFeito] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const fora = erroDaSenha(senha);
    if (fora) return setErro(fora);
    setSalvando(true);
    try {
      await api(`/api/usuarios/${usuario.id}/senha`, { metodo: 'POST', corpo: { senha } });
      setFeito(true);
      aoRedefinir();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setSalvando(false);
    }
  }

  if (feito) {
    return (
      <div className="modal__conteudo">
        <p>
          Senha redefinida. As sessões abertas desse usuário foram encerradas. Repasse a senha provisória abaixo: no próximo acesso o sistema pede para ele
          criar a própria senha.
        </p>
        <p className="cad-senha">
          <code>{senha}</code>
        </p>
        <div className="cad-acoes-form">
          <button type="button" className="botao botao--discreto" onClick={() => void navigator.clipboard?.writeText(senha)}>
            Copiar senha
          </button>
          <button type="button" className="botao botao--primario" onClick={aoFechar}>
            Concluir
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="cad-form" onSubmit={(e) => void enviar(e)}>
      <p className="cad-confirmacao__texto">
        Situação atual:{' '}
        <span className={`etiqueta ${usuario.senhaProvisoria ? 'etiqueta--atencao' : 'etiqueta--tranquilo'}`}>
          {usuario.senhaProvisoria ? 'Senha provisória' : 'Senha definida pelo usuário'}
        </span>
      </p>
      <p className="texto-discreto">
        Ao redefinir, a senha abaixo vira a senha provisória: as sessões abertas do usuário são encerradas e, no próximo login, o sistema pede para ele criar a
        própria senha.
      </p>
      <div className="cad-campo">
        <label htmlFor={`${id}-senha`}>Nova senha provisória *</label>
        <div className="cad-linha-campo">
          <input id={`${id}-senha`} value={senha} onChange={(e) => setSenha(e.target.value)} minLength={12} maxLength={128} required autoComplete="off" />
          <button type="button" className="botao botao--discreto" onClick={() => setSenha(gerarSenha())}>
            Gerar
          </button>
        </div>
        <DicasSenha senha={senha} />
      </div>
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      <div className="cad-acoes-form">
        <button type="button" className="botao botao--discreto" onClick={aoFechar} disabled={salvando}>
          Cancelar
        </button>
        <button type="submit" className="botao botao--primario" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Redefinir senha'}
        </button>
      </div>
    </form>
  );
}
