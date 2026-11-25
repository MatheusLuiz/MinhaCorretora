'use client';

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';

import { Confirmacao } from '@/components/cadastros/Confirmacao';
import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

interface Usuario {
  id: string;
  nome: string;
  email: string;
  ativo: boolean;
  perfilId: number | null;
  setorId: number | null;
  perfil: string | null;
  setor: string | null;
}

type Opcao = { id: number; rotulo: string };
type Situacao = 'ativos' | 'desabilitados' | 'todos';

/** Senha provisória legível (sem 0/O, 1/l) com 14 caracteres. */
function gerarSenha(): string {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `Corretora-${Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join('')}`;
}

/**
 * Configurações › Acessos › Usuários.
 * Criar (com senha provisória), editar nome/e-mail/perfil/setor, redefinir senha,
 * desabilitar (encerra as sessões na hora) e excluir. Ninguém desabilita, exclui
 * ou troca o perfil de si mesmo (o backend bloqueia).
 */
export function PainelUsuarios(): React.JSX.Element {
  const permissao = usePermissaoTela('usuario');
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

  return (
    <div className="cad">
      <div className="cad-barra">
        <input type="search" className="cad-barra__busca" placeholder="Buscar por nome ou e-mail…" aria-label="Buscar usuários" value={busca} onChange={(e) => setBusca(e.target.value)} />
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
              <th>Situação</th>
              <th className="cad-tabela__acoes">
                <span className="visualmente-oculto">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {itens.map((u) => (
              <tr key={u.id} className={u.ativo ? undefined : 'cad-linha--desabilitada'}>
                <td>
                  {u.nome}
                  {u.id === eu && <span className="etiqueta etiqueta--tranquilo cad-voce">você</span>}
                </td>
                <td>{u.email}</td>
                <td>{u.perfil ?? <span className="texto-discreto">sem perfil</span>}</td>
                <td>{u.setor ?? '—'}</td>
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
                <td colSpan={6} className="cad-vazio">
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
          perfis={perfis}
          setores={setores}
          aoFechar={() => setFormulario(null)}
          aoSalvar={() => {
            setFormulario(null);
            void carregar();
          }}
        />
      )}

      {senhaDe && <FormularioSenha usuario={senhaDe} aoFechar={() => setSenhaDe(null)} />}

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
}: {
  usuario: Usuario | null;
  ehVoce: boolean;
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

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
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
            Passe para <strong>{nome}</strong> o e-mail e a senha provisória abaixo. Ela não será mostrada de novo.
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
    <Modal aberto aoFechar={aoFechar} titulo={usuario ? 'Editar usuário' : 'Novo usuário'} descricao={usuario?.email} tamanho="medio">
      <form className="cad-form" onSubmit={(e) => void enviar(e)}>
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
          {!usuario && (
            <div className="cad-campo cad-campo--largo">
              <label htmlFor={`${id}-senha`}>Senha provisória *</label>
              <div className="cad-linha-campo">
                <input id={`${id}-senha`} value={senha} onChange={(e) => setSenha(e.target.value)} minLength={8} maxLength={128} required autoComplete="off" />
                <button type="button" className="botao botao--discreto" onClick={() => setSenha(gerarSenha())}>
                  Gerar outra
                </button>
              </div>
              <small className="cad-campo__ajuda">Mínimo de 8 caracteres. Você vai ver a senha de novo ao salvar, para repassar ao usuário.</small>
            </div>
          )}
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
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FormularioSenha({ usuario, aoFechar }: { usuario: Usuario; aoFechar: () => void }) {
  const id = useId();
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [feito, setFeito] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await api(`/api/usuarios/${usuario.id}/senha`, { metodo: 'POST', corpo: { senha } });
      setFeito(true);
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal aberto aoFechar={aoFechar} titulo="Redefinir senha" descricao={`${usuario.nome} — ${usuario.email}`} tamanho="pequeno">
      {feito ? (
        <div className="modal__conteudo">
          <p>Senha redefinida. As sessões abertas desse usuário foram encerradas. Repasse a nova senha:</p>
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
      ) : (
        <form className="cad-form" onSubmit={(e) => void enviar(e)}>
          <div className="cad-campo">
            <label htmlFor={`${id}-senha`}>Nova senha *</label>
            <div className="cad-linha-campo">
              <input id={`${id}-senha`} value={senha} onChange={(e) => setSenha(e.target.value)} minLength={8} maxLength={128} required autoComplete="off" />
              <button type="button" className="botao botao--discreto" onClick={() => setSenha(gerarSenha())}>
                Gerar
              </button>
            </div>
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
              {salvando ? 'Salvando…' : 'Redefinir'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
