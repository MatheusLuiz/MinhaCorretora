import type { Metadata, Viewport } from 'next';

import '@/styles/global.css';
import '@/styles/app.css';
import '@/styles/sidebar.css';
import '@/styles/painel.css';
import '@/styles/menu-usuario.css';
import '@/styles/modal.css';
import '@/styles/cadastros.css';
import '@/styles/importacao.css';
import '@/styles/clientes-cadastro.css';
import '@/styles/clientes-lista.css';
import '@/styles/cotacao-valores.css';
import '@/styles/cotacoes-lista.css';
import '@/styles/cotacoes-quadro.css';
import '@/styles/cotacao-detalhe.css';
import '@/styles/clientes-ficha.css';
import '@/styles/pendencias.css';
import '@/styles/clientes-ficha-detalhe.css';

export const metadata: Metadata = {
  title: 'MinhaCorretora',
  description: 'Sistema da corretora MinhaCorretora.',
};

export const viewport: Viewport = {
  themeColor: '#1e2041',
  colorScheme: 'light dark',
};

/*
 * Aplica o tema salvo ANTES de qualquer pintura (modelo do projeto antigo).
 * No React chegaria tarde: quem escolheu escuro veria um lampejo branco.
 * A chave 'minhacorretora:tema' é a MESMA de src/lib/tema.ts — mudar uma, mudar a outra.
 * try/catch: localStorage LANÇA em janela anônima ou com dados bloqueados.
 */
const scriptTema = `try {
  var t = localStorage.getItem('minhacorretora:tema');
  if (t === 'claro') document.documentElement.setAttribute('data-theme', 'light');
  else if (t === 'escuro') document.documentElement.setAttribute('data-theme', 'dark');
  else if (t === 'rosa') {
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.setAttribute('data-paleta', 'rosa');
  }
} catch (e) {}`;

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // suppressHydrationWarning: o script acima muda atributos do <html> antes do React.
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: scriptTema }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
