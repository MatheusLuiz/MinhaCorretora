'use client';

import { useEffect, useId, useRef } from 'react';

interface Props {
  aberto: boolean;
  aoFechar: () => void;
  titulo: string;
  descricao?: string;
  children: React.ReactNode;
  /** Largura máxima. 'largo' para conteúdo com tabela. */
  tamanho?: 'pequeno' | 'medio' | 'largo';
  /**
   * Altura fixa: o modal não cresce nem encolhe conforme o conteúdo (útil
   * quando há navegação interna, como Configurações); o corpo rola por dentro.
   */
  alturaFixa?: boolean;
}

/**
 * Diálogo modal sobre o elemento `<dialog>` nativo.
 *
 * Usar o elemento nativo em vez de uma `<div>` com `position: fixed` não é
 * preciosismo — ele entrega de graça quatro coisas que uma implementação manual
 * erra com frequência:
 *
 *   • prisão de foco: Tab circula dentro do diálogo, sem escapar para os links
 *     da página atrás;
 *   • `Esc` fecha, sem listener de teclado nosso;
 *   • camada superior do navegador, acima de qualquer `z-index` da página, o
 *     que evita a corrida de z-index que sempre aparece depois;
 *   • `inert` implícito no resto do documento: leitor de tela não lê o conteúdo
 *     de trás, que é a falha mais comum de modal caseiro.
 *
 * O que ele NÃO entrega e precisamos escrever: fechar ao clicar no fundo, e
 * devolver o foco ao elemento que abriu o diálogo.
 */
export function Modal({
  aberto,
  aoFechar,
  titulo,
  descricao,
  children,
  tamanho = 'medio',
  alturaFixa = false,
}: Props): React.JSX.Element | null {
  const refDialogo = useRef<HTMLDialogElement>(null);
  const refFocoAnterior = useRef<HTMLElement | null>(null);
  // Ids próprios: com um modal aberto sobre outro (as permissões do papel,
  // sobre Configurações), ids fixos repetiriam e o título lido seria o errado.
  const id = useId();

  /** Destrava a rolagem só se não sobrar outro modal aberto por baixo. */
  const liberarRolagem = (): void => {
    const outroAberto = [...document.querySelectorAll('dialog[open]')].some((d) => d !== refDialogo.current);
    if (!outroAberto) document.body.style.overflow = '';
  };

  useEffect(() => {
    const dialogo = refDialogo.current;
    if (!dialogo) return;

    if (aberto && !dialogo.open) {
      // Guarda quem tinha o foco para devolvê-lo ao fechar. Sem isso, o foco
      // volta para o <body> e quem usa teclado recomeça a navegação do topo.
      refFocoAnterior.current = document.activeElement as HTMLElement | null;
      dialogo.showModal();
      // Trava a rolagem do fundo: sem isso, rolar dentro do modal "vaza" para a
      // página atrás quando o conteúdo do modal chega ao fim.
      document.body.style.overflow = 'hidden';
    }

    if (!aberto && dialogo.open) {
      dialogo.close();
    }
  }, [aberto]);

  useEffect(() => {
    return () => {
      liberarRolagem();
    };
  }, []);

  function aoFecharDialogo(): void {
    liberarRolagem();
    refFocoAnterior.current?.focus();
    aoFechar();
  }

  /**
   * Clique no fundo.
   *
   * O `<dialog>` recebe o evento do backdrop como se fosse nele mesmo, então
   * comparar `event.target` com o próprio diálogo é o que distingue "clicou
   * fora" de "clicou no conteúdo".
   */
  function aoClicar(evento: React.MouseEvent<HTMLDialogElement>): void {
    if (evento.target === refDialogo.current) {
      aoFecharDialogo();
    }
  }

  /**
   * Fechamento nativo (Esc ou dialog.close()).
   *
   * O `close` não borbulha no DOM, mas o React o propaga pela ÁRVORE DE
   * COMPONENTES: com um modal dentro de outro (formulário sobre Configurações),
   * o Esc no de dentro chegava ao onClose do de fora e fechava os dois.
   * Só reage ao fechamento DESTE diálogo.
   */
  function aoFecharNativo(evento: React.SyntheticEvent<HTMLDialogElement>): void {
    if (evento.target !== refDialogo.current) return;
    aoFecharDialogo();
  }

  return (
    <dialog
      ref={refDialogo}
      className={`modal modal--${tamanho}${alturaFixa ? ' modal--altura-fixa' : ''}`}
      onClose={aoFecharNativo}
      onClick={aoClicar}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={descricao ? `${id}-descricao` : undefined}
    >
      <div className="modal__caixa">
        <header className="modal__cabecalho">
          <div>
            <h2 id={`${id}-titulo`}>{titulo}</h2>
            {descricao && (
              <p id={`${id}-descricao`} className="texto-discreto">
                {descricao}
              </p>
            )}
          </div>

          <button
            type="button"
            className="modal__fechar"
            onClick={aoFecharDialogo}
            aria-label="Fechar"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div className="modal__corpo">{children}</div>
      </div>
    </dialog>
  );
}
