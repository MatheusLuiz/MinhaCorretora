'use client';

import Link from 'next/link';
import { useEffect } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';

/**
 * Erro inesperado numa tela do sistema (01/12/2026). O menu lateral continua: o usuário tenta de novo ou
 * vai para outra tela, em vez da página padrão do Next ("Application error", em inglês e sem saída).
 * O código (digest) liga ao registro no log do servidor; a mensagem técnica não aparece na tela.
 */
export default function ErroDaTela({ error, retry }: { error: unknown; retry: () => void }): React.JSX.Element {
  const codigo = error instanceof Error && 'digest' in error ? String((error as Error & { digest?: string }).digest ?? '') : '';

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="painel painel--tela">
      <CabecalhoPainel titulo="Algo deu errado" />
      <section className="cartao">
        <p className="alerta alerta--erro">
          Não foi possível mostrar esta tela. Tente de novo; se continuar, avise o suporte{codigo ? ` informando o código ${codigo}` : ''}.
        </p>
        <p>
          <button type="button" className="botao botao--primario" onClick={() => retry()}>
            Tentar de novo
          </button>{' '}
          <Link href="/" className="botao botao--discreto">
            Ir para o início
          </Link>
        </p>
      </section>
    </div>
  );
}
