'use client';

import { useEffect, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';

/**
 * Aba "Início" (usuário, 09/12/2026: "cards padrões por perfil, ao acessar perfil e permissões tenha uma aba de
 * início... ou que possa liberar também no usuário diretamente"). Marca quais cards de número aparecem no Início.
 * No usuário, os do perfil ficam travados e marcados: aqui ele ganha cards a mais (soma). Em qualquer caso o card só
 * aparece se a pessoa puder ver a tela dele.
 */
interface Cartao {
  chave: string;
  titulo: string;
  /** Nome da tela que o card exige. */
  tela: string;
  doPerfil: boolean;
  marcado: boolean;
}

export function EditorCartoesInicio({ endereco, editavel, aviso }: { endereco: string; editavel: boolean; aviso?: React.ReactNode }): React.JSX.Element {
  const [cartoes, setCartoes] = useState<Cartao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api<{ cartoes: Cartao[] }>(endereco)
      .then((r) => setCartoes(r.cartoes))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [endereco]);

  function alternar(chave: string, marcado: boolean) {
    setMensagem(null);
    setCartoes((cs) => cs && cs.map((c) => (c.chave === chave ? { ...c, marcado } : c)));
  }

  async function salvar() {
    if (!cartoes) return;
    setErro(null);
    setOcupado(true);
    try {
      await api(endereco, { metodo: 'PUT', corpo: { cartoes: cartoes.filter((c) => c.marcado && !c.doPerfil).map((c) => c.chave) } });
      setMensagem('Cards do Início salvos.');
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="cad-matriz cad-matriz--embutida">
      {!cartoes && !erro && <p className="texto-discreto">Carregando…</p>}
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      {aviso}
      {cartoes && (
        <>
          <fieldset className="arv__caixa inicio-cartoes">
            <legend>Cards de número do Início</legend>
            {cartoes.map((c) => (
              <label key={c.chave} className="inicio-cartoes__item">
                <input
                  type="checkbox"
                  checked={c.marcado || c.doPerfil}
                  disabled={!editavel || c.doPerfil}
                  onChange={(e) => alternar(c.chave, e.target.checked)}
                />
                <span>
                  <strong>{c.titulo}</strong>
                  <small className="texto-discreto">
                    {c.doPerfil ? 'pelo perfil · ' : ''}precisa ver a tela {c.tela}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="cad-acoes-form cad-matriz__rodape">
            {mensagem && <span className="cad-salvo">{mensagem}</span>}
            {editavel && (
              <button type="button" className="botao botao--primario" onClick={() => void salvar()} disabled={ocupado}>
                Salvar cards
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
