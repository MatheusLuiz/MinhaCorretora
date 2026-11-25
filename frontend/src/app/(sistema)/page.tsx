import { Suspense } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { minhasPermissoes } from '@/lib/api-servidor';

export default function Inicio() {
  return (
    <div className="painel">
      <CabecalhoPainel titulo="Início" descricao="Seu acesso no sistema" />
      <Suspense fallback={<p className="texto-discreto">Carregando…</p>}>
        <MeuAcesso />
      </Suspense>
    </div>
  );
}

async function MeuAcesso() {
  const eu = await minhasPermissoes();
  if (!eu) return null;

  return (
    <section className="cartao">
      <header className="cartao__cabecalho">
        <h2>
          {eu.perfil ?? 'Sem perfil'}
          {eu.setor ? ` · ${eu.setor}` : ''}
        </h2>
        <p className="texto-discreto">Telas que o seu perfil pode usar. As telas em si ainda serão construídas.</p>
      </header>

      {eu.telas.length === 0 ? (
        <p className="alerta alerta--aviso">
          Seu usuário ainda não tem perfil de acesso. Peça a um administrador para atribuir um perfil.
        </p>
      ) : (
        <div className="tabela-rolante">
          <table className="tabela">
            <thead>
              <tr>
                <th>Tela</th>
                <th>Onde</th>
                <th>Ver</th>
                <th>Incluir</th>
                <th>Editar</th>
                <th>Excluir</th>
              </tr>
            </thead>
            <tbody>
              {eu.telas.map((t) => (
                <tr key={t.codigo}>
                  <td>{t.nome}</td>
                  <td className={t.rota ? 'tabela__mono' : 'texto-discreto'}>{t.rota ?? 'Configurações'}</td>
                  {[t.visualizar, t.incluir, t.editar, t.excluir].map((pode, i) => (
                    <td key={i}>{pode ? '✓' : '—'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
