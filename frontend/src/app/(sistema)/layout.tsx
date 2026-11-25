import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { Sidebar } from '@/components/Sidebar';
import { TituloProvider } from '@/components/Titulo';
import { Topbar } from '@/components/Topbar';
import { minhasPermissoes } from '@/lib/api-servidor';

/**
 * Moldura das telas internas (modelo LayoutApp do projeto antigo):
 * barra lateral + barra superior + conteúdo rolável. Quem rola é a coluna,
 * não o <body>: a sidebar fica parada enquanto uma tela longa desce.
 *
 * Next 16 (Cache Components): ler a sessão é dado de requisição, então a
 * moldura inteira fica dentro de <Suspense>.
 */
export default function LayoutSistema({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<div className="carregando-tela">Carregando…</div>}>
      <Moldura>{children}</Moldura>
    </Suspense>
  );
}

async function Moldura({ children }: { children: React.ReactNode }) {
  const eu = await minhasPermissoes();
  // O proxy só viu que havia cookie; se a sessão expirou ou é inválida, volta ao login.
  if (!eu) redirect('/login');

  const permissoes = eu.telas.map((t) => ({ codigo: t.codigo, visualizar: t.visualizar, incluir: t.incluir }));

  return (
    <TituloProvider>
      <div className="layout">
        <a href="#conteudo" className="pular-navegacao">
          Pular para o conteúdo
        </a>

        <Sidebar permissoes={permissoes} />

        <div className="layout__coluna">
          <Topbar usuario={{ nome: eu.usuario.nome, email: eu.usuario.email, perfil: eu.perfil }} />

          <main className="layout__conteudo" id="conteudo">
            {children}
          </main>
        </div>
      </div>
    </TituloProvider>
  );
}
