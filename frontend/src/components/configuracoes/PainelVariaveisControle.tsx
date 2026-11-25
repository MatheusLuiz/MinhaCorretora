'use client';

import { useEffect, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

interface Variavel {
  chave: string;
  nome: string;
  descricao: string | null;
  tipo: 'booleano';
  valor: boolean;
  atualizadoEm: string;
}

/**
 * Configurações › Sistema › Variáveis de controle.
 * As variáveis nascem nas migrations (cada uma tem efeito no código); aqui
 * só se liga e desliga. Toda mudança vai para a auditoria.
 */
export function PainelVariaveisControle(): React.JSX.Element {
  const permissao = usePermissaoTela('variavel_controle');
  const [variaveis, setVariaveis] = useState<Variavel[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    api<Variavel[]>('/api/controles')
      .then((vs) => !cancelado && setVariaveis(vs))
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, []);

  async function alternar(v: Variavel) {
    setSalvando(v.chave);
    setErro(null);
    try {
      await api(`/api/controles/${v.chave}`, { metodo: 'PUT', corpo: { valor: !v.valor } });
      setVariaveis(await api<Variavel[]>('/api/controles'));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(null);
    }
  }

  const podeEditar = permissao?.editar === true;

  return (
    <div className="cad">
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      {!variaveis && !erro && <p className="texto-discreto">Carregando…</p>}
      <ul className="controles">
        {variaveis?.map((v) => (
          <li key={v.chave} className="controle">
            <div className="controle__texto">
              <strong id={`ctl-${v.chave}`}>{v.nome}</strong>
              {v.descricao && <p className="texto-discreto">{v.descricao}</p>}
              <small className="texto-discreto">
                Alterado em {new Date(v.atualizadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              </small>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={v.valor}
              aria-labelledby={`ctl-${v.chave}`}
              className={`interruptor${v.valor ? ' interruptor--ligado' : ''}`}
              onClick={() => void alternar(v)}
              disabled={!podeEditar || salvando === v.chave}
              title={podeEditar ? undefined : 'Seu perfil não pode alterar variáveis de controle'}
            >
              <span className="interruptor__trilho" aria-hidden="true">
                <span className="interruptor__bolinha" />
              </span>
              <span className="interruptor__rotulo">{v.valor ? 'Ligada' : 'Desligada'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
