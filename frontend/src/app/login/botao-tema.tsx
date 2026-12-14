'use client';

import { useEffect, useState } from 'react';

import { OPCOES_TEMA, SeletorTema } from '@/components/SeletorTema';
import { aplicarTema, gravarTema, marcarTemaDoLogin, temaEfetivo, type TemaVisivel } from '@/lib/tema';

/**
 * Tema na TELA DE LOGIN (usuário, 04/12/2026: "o usuário não consegue trocar a cor ali do layout"). Aplica na hora;
 * depois do login o menu do usuário grava a escolha como preferência dele.
 */
export function BotaoTemaLogin(): React.JSX.Element {
  const [aberto, setAberto] = useState(false);
  const [tema, setTema] = useState<TemaVisivel>('claro');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o tema real só existe no navegador
    setTema(temaEfetivo());
  }, []);

  function escolher(proximo: TemaVisivel): void {
    setTema(proximo);
    aplicarTema(proximo);
    gravarTema(proximo);
    marcarTemaDoLogin(proximo);
  }

  return (
    <>
      <button type="button" className="login__tema" onClick={() => setAberto(true)} aria-haspopup="dialog">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z" />
          <circle cx="7.5" cy="11.5" r="1" />
          <circle cx="10.5" cy="7.5" r="1" />
          <circle cx="15" cy="8" r="1" />
        </svg>
        Tema: {OPCOES_TEMA.find((o) => o.tema === tema)?.nome}
      </button>
      <SeletorTema aberto={aberto} atual={tema} aoEscolher={escolher} aoFechar={() => setAberto(false)} />
    </>
  );
}
