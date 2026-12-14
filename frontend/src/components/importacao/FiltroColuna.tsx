'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Cabeçalho de coluna com filtro, no estilo do Excel (usuário, 01/12/2026: "um ícone de filtro em cada
 * head, do lado direito, no fim de cada palavra; ao clicar expandir para filtrar de A a Z, de Z a A e
 * personalizado"). O menu abre em posição fixa para não ser cortado pela rolagem da tabela.
 */

export type Direcao = 'asc' | 'desc';

const LARGURA_MENU = 248;

function Funil({ ativo }: { ativo: boolean }): React.JSX.Element {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={ativo ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path d="M3 4h18l-7 8.5V19l-4 2v-8.5L3 4z" />
    </svg>
  );
}

interface Props {
  rotulo: string;
  /** Esta coluna é a que está com o menu aberto. */
  aberto: boolean;
  aoAbrir: (abrir: boolean) => void;
  /** Ordenação atual desta coluna (null: a tabela está ordenada por outra). */
  ordem: Direcao | null;
  aoOrdenar: (d: Direcao) => void;
  /** Há filtro personalizado ligado nesta coluna. */
  filtrada: boolean;
  aoLimpar?: () => void;
  rotuloAsc?: string;
  rotuloDesc?: string;
  /** Conteúdo do "Personalizado" (sem ele, o menu só ordena). */
  children?: React.ReactNode;
  alinharDireita?: boolean;
}

export function FiltroColuna({
  rotulo,
  aberto,
  aoAbrir,
  ordem,
  aoOrdenar,
  filtrada,
  aoLimpar,
  rotuloAsc = 'Ordenar de A a Z',
  rotuloDesc = 'Ordenar de Z a A',
  children,
  alinharDireita,
}: Props): React.JSX.Element {
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Posição do menu: embaixo do ícone, sem sair da tela.
  useLayoutEffect(() => {
    if (!aberto || !botao.current) return setPos(null);
    const r = botao.current.getBoundingClientRect();
    // Abre a partir do ícone para a direita (à esquerda ficaria atrás da barra lateral nas 1ªs colunas);
    // só volta para a esquerda quando não cabe até o fim da tela.
    const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - LARGURA_MENU - 8));
    setPos({ top: r.bottom + 6, left });
  }, [aberto]);

  // Fecha ao clicar fora, no Esc, ao rolar ou redimensionar.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!menu.current?.contains(alvo) && !botao.current?.contains(alvo)) aoAbrir(false);
    };
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && aoAbrir(false);
    const fechar = (e: Event) => {
      if (e.type === 'scroll' && menu.current?.contains(e.target as Node)) return; // rolar a lista do próprio menu
      aoAbrir(false);
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', tecla);
    window.addEventListener('scroll', fechar, true);
    window.addEventListener('resize', fechar);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', tecla);
      window.removeEventListener('scroll', fechar, true);
      window.removeEventListener('resize', fechar);
    };
  }, [aberto, aoAbrir]);

  const marcado = filtrada || ordem !== null;
  return (
    <span className={`filtro-col${alinharDireita ? ' filtro-col--direita' : ''}`}>
      <span>{rotulo}</span>
      {ordem && (
        <span className="filtro-col__seta" aria-hidden="true">
          {ordem === 'asc' ? '↑' : '↓'}
        </span>
      )}
      <button
        ref={botao}
        type="button"
        className={`filtro-col__botao${marcado ? ' filtro-col__botao--ativo' : ''}${aberto ? ' filtro-col__botao--aberto' : ''}`}
        onClick={() => aoAbrir(!aberto)}
        aria-label={`Filtrar e ordenar ${rotulo}`}
        aria-expanded={aberto}
        title={filtrada ? `${rotulo}: com filtro` : `Filtrar e ordenar ${rotulo}`}
      >
        <Funil ativo={filtrada} />
      </button>
      {aberto && pos && (
        <div
          ref={menu}
          className="filtro-col__menu"
          style={{ top: pos.top, left: pos.left, width: LARGURA_MENU }}
          role="dialog"
          aria-label={`Filtro de ${rotulo}`}
        >
          <button type="button" className={`filtro-col__opcao${ordem === 'asc' ? ' filtro-col__opcao--ativa' : ''}`} onClick={() => aoOrdenar('asc')}>
            <span aria-hidden="true">↑</span> {rotuloAsc}
          </button>
          <button type="button" className={`filtro-col__opcao${ordem === 'desc' ? ' filtro-col__opcao--ativa' : ''}`} onClick={() => aoOrdenar('desc')}>
            <span aria-hidden="true">↓</span> {rotuloDesc}
          </button>
          {children && (
            <>
              <div className="filtro-col__titulo">Personalizado</div>
              <div className="filtro-col__corpo">{children}</div>
            </>
          )}
          {filtrada && aoLimpar && (
            <button type="button" className="filtro-col__limpar" onClick={aoLimpar}>
              × Limpar filtro de {rotulo}
            </button>
          )}
        </div>
      )}
    </span>
  );
}

/** Lista de valores com caixas de marcar (null = todos marcados), com busca quando é comprida. */
export function ListaValores({
  valores,
  selecionados,
  aoMudar,
}: {
  valores: string[];
  selecionados: string[] | null;
  aoMudar: (s: string[] | null) => void;
}): React.JSX.Element {
  const [busca, setBusca] = useState('');
  const b = busca.trim().toLowerCase();
  const visiveis = b ? valores.filter((v) => v.toLowerCase().includes(b)) : valores;
  const marcado = (v: string) => selecionados === null || selecionados.includes(v);
  const todos = selecionados === null;
  const alternar = (v: string) => {
    const atual = selecionados ?? valores;
    const novo = atual.includes(v) ? atual.filter((x) => x !== v) : [...atual, v];
    aoMudar(novo.length === valores.length ? null : novo);
  };
  return (
    <div className="filtro-col__lista">
      {valores.length > 7 && (
        <input type="search" className="filtro-col__busca" placeholder="Procurar…" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
      )}
      <label className="filtro-col__item filtro-col__item--todos">
        <input type="checkbox" checked={todos} onChange={() => aoMudar(todos ? [] : null)} />
        Selecionar tudo
      </label>
      <div className="filtro-col__itens">
        {visiveis.map((v) => (
          <label key={v} className="filtro-col__item">
            <input type="checkbox" checked={marcado(v)} onChange={() => alternar(v)} />
            <span>{v}</span>
          </label>
        ))}
        {!visiveis.length && <span className="texto-discreto">Nada encontrado.</span>}
      </div>
    </div>
  );
}
