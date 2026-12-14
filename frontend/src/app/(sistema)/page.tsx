import { Suspense } from 'react';
import Link from 'next/link';

import { Icone } from '@/components/Icone';
import { CabecalhoPainel } from '@/components/Titulo';
import { apiServidor, minhasPermissoes } from '@/lib/api-servidor';
import { ATALHOS_PADRAO, CATALOGO_ATALHOS } from '@/lib/atalhos';
import { formatarInteiro, formatarMoeda } from '@/lib/formatos';

/**
 * INÍCIO (usuário, 04/12/2026: "o que tem para fazer hoje"): números do dia (cada um leva à sua tela) e
 * atalhos para as telas principais. Tudo filtrado pelo perfil.
 */

type Cartao = { chave: string; titulo: string; valor: number; formato: 'numero' | 'moeda'; detalhe: string; para: string };

export default function Inicio() {
  return (
    <div className="painel">
      <CabecalhoPainel titulo="Início" descricao="O que tem para fazer hoje" />
      <Suspense fallback={<p className="texto-discreto">Carregando…</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}

async function Conteudo() {
  const [eu, resumo] = await Promise.all([minhasPermissoes(), apiServidor<{ cartoes: Cartao[] }>('/api/inicio')]);
  if (!eu) return null;
  if (eu.telas.length === 0)
    return <p className="alerta alerta--aviso">Seu usuário ainda não tem perfil de acesso. Peça a um administrador para atribuir um perfil.</p>;

  const vejo = new Set(eu.telas.filter((t) => t.visualizar).map((t) => t.codigo));
  // Atalhos: os marcados com estrela no menu; sem nenhum, os padrão (09/12/2026). Só telas que o perfil vê.
  const escolhidos = (eu.atalhos ?? []).length > 0;
  const atalhos = (escolhidos ? eu.atalhos : ATALHOS_PADRAO).map((para) => ({ para, ...CATALOGO_ATALHOS[para]! })).filter((a) => a.rotulo && vejo.has(a.tela));
  const cartoes = resumo.status === 200 ? (resumo.dados?.cartoes ?? []) : [];

  return (
    <>
      {resumo.status !== 200 && <p className="alerta alerta--aviso">Não foi possível carregar os números agora.</p>}
      {cartoes.length > 0 && (
        <section className="numeros inicio-numeros" aria-label="Números do dia">
          {cartoes.map((c) => (
            <Link key={c.chave} href={c.para} className="numero numero--clicavel inicio-numero">
              <span className="numero__rotulo">{c.titulo}</span>
              <strong className="numero__valor">{c.formato === 'moeda' ? formatarMoeda(c.valor) : formatarInteiro(c.valor)}</strong>
              <span className="numero__nota">{c.detalhe}</span>
            </Link>
          ))}
        </section>
      )}

      {atalhos.length > 0 && (
        <section className="cartao">
          <header className="cartao__cabecalho">
            <h2>Atalhos</h2>
            <p className="texto-discreto">
              {escolhidos
                ? 'Os seus atalhos. Para tirar ou pôr outro, use a ☆ no menu lateral.'
                : 'Para escolher os seus atalhos, marque a ☆ da tela no menu lateral.'}
            </p>
          </header>
          <nav className="inicio-atalhos" aria-label="Atalhos">
            {atalhos.map((a) => (
              <Link key={a.para} href={a.para} className="inicio-atalho">
                <Icone nome={a.icone} tamanho={22} />
                <span>
                  <strong>{a.rotulo}</strong>
                  <small>{a.descricao}</small>
                </span>
              </Link>
            ))}
          </nav>
        </section>
      )}
    </>
  );
}
