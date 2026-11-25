'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * O título da tela aberta, mostrado na TOPBAR (modelo do projeto antigo:
 * título e subtítulo ficam na barra de cima e trocam conforme a navegação).
 * Quem informa é o `CabecalhoPainel` de cada página — não uma lista de
 * títulos por rota, que divergiria da página na primeira tela nova.
 */
export interface TituloDaTela {
  titulo: string;
  descricao?: string;
}

interface TituloContextValor {
  atual: TituloDaTela | null;
  definir: (titulo: TituloDaTela | null) => void;
}

const TituloContext = createContext<TituloContextValor | null>(null);

export function TituloProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [atual, setAtual] = useState<TituloDaTela | null>(null);
  const definir = useCallback((t: TituloDaTela | null) => setAtual(t), []);
  const valor = useMemo(() => ({ atual, definir }), [atual, definir]);
  return <TituloContext.Provider value={valor}>{children}</TituloContext.Provider>;
}

export function useTitulo(): TituloContextValor {
  const ctx = useContext(TituloContext);
  if (!ctx) throw new Error('useTitulo precisa estar dentro de <TituloProvider>.');
  return ctx;
}

/**
 * Cabeçalho padrão de página. Título e subtítulo vão para a topbar; aqui fica
 * só o que é da página (`acoes`, alinhadas à direita).
 */
export function CabecalhoPainel({
  titulo,
  descricao,
  acoes,
}: {
  titulo: string;
  descricao?: string;
  acoes?: React.ReactNode;
}): React.JSX.Element | null {
  const { definir } = useTitulo();

  useEffect(() => {
    definir({ titulo, descricao });
    document.title = `${titulo} — MinhaCorretora`;
  }, [definir, titulo, descricao]);

  // Ao sair da tela o título sai junto: uma tela sem cabeçalho não herda o nome da anterior.
  useEffect(() => () => definir(null), [definir]);

  if (!acoes) return null;

  return (
    <div className="painel__cabecalho painel__cabecalho--so-acoes">
      <div className="painel__acoes">{acoes}</div>
    </div>
  );
}
