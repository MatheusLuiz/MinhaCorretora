import { Suspense } from 'react';
import { notFound } from 'next/navigation';

import { CabecalhoPainel } from '@/components/Titulo';
import { minhasPermissoes } from '@/lib/api-servidor';

/**
 * Página provisória para as telas do menu que ainda não foram construídas.
 * Quando uma tela real for criada (ex.: app/(sistema)/pessoas/page.tsx), ela
 * tem prioridade sobre esta rota pega-tudo. Endereço que não é tela -> 404.
 */
export default function TelaEmConstrucao({ params }: PageProps<'/[...rota]'>) {
  return (
    <div className="painel">
      <Suspense fallback={<p className="texto-discreto">Carregando…</p>}>
        <Conteudo params={params} />
      </Suspense>
    </div>
  );
}

async function Conteudo({ params }: { params: Promise<{ rota: string[] }> }) {
  const { rota } = await params;
  const caminho = '/' + rota.join('/');
  const eu = await minhasPermissoes();
  const tela = eu?.telas.find((t) => t.rota === caminho);

  if (!tela) notFound();

  if (!tela.visualizar) {
    return (
      <>
        <CabecalhoPainel titulo={tela.nome} />
        <p className="alerta alerta--erro">Você não tem permissão para acessar esta tela.</p>
      </>
    );
  }

  return (
    <>
      <CabecalhoPainel titulo={tela.nome} descricao="Em construção" />
      <section className="cartao">
        <p className="texto-discreto">Esta tela ainda será construída.</p>
      </section>
    </>
  );
}
