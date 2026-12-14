'use client';

import { useEffect } from 'react';

/**
 * Erro no layout raiz (01/12/2026): substitui o documento inteiro, por isso tem <html>/<body> próprios e
 * estilo embutido (os CSS do sistema não chegam aqui). Em português e com "Tentar de novo".
 */
export default function ErroGeral({ error, retry }: { error: unknown; retry: () => void }): React.JSX.Element {
  const codigo = error instanceof Error && 'digest' in error ? String((error as Error & { digest?: string }).digest ?? '') : '';

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0, colorScheme: 'light dark' }}>
        <title>Erro — MinhaCorretora</title>
        <main style={{ maxWidth: 480, padding: '0 1rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.4rem' }}>Algo deu errado</h1>
          <p>O sistema não conseguiu abrir. Tente de novo; se continuar, avise o suporte{codigo ? ` informando o código ${codigo}` : ''}.</p>
          <p style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
            <button type="button" onClick={() => retry()} style={{ padding: '0.5rem 1rem', cursor: 'pointer' }}>
              Tentar de novo
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- aqui o roteador do Next pode não estar de pé */}
            <a href="/" style={{ padding: '0.5rem 1rem' }}>
              Ir para o início
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
