'use client';

import { Modal } from '@/components/Modal';
import type { TemaVisivel } from '@/lib/tema';

/**
 * As amostras são as cores de CADA tema escritas aqui, e não os tokens do CSS:
 * os tokens valem só para o tema ATIVO, e a amostra do escuro precisa aparecer
 * escura mesmo com a tela clara. Mudou a paleta em `global.css`? Mude aqui.
 */
export const OPCOES_TEMA: { tema: TemaVisivel; nome: string; descricao: string; cores: [string, string, string] }[] = [
  { tema: 'claro', nome: 'Claro', descricao: 'Branco e azul, o padrão.', cores: ['#e9f1f8', '#ffffff', '#00669c'] },
  { tema: 'escuro', nome: 'Escuro', descricao: 'Para ambiente com pouca luz.', cores: ['#101317', '#171b21', '#0d8fd1'] },
  { tema: 'rosa', nome: 'Rosa', descricao: 'Claro, em branco e rosa.', cores: ['#fbe8ef', '#ffffff', '#c2185b'] },
];

interface Props {
  aberto: boolean;
  atual: TemaVisivel;
  aoEscolher: (tema: TemaVisivel) => void;
  aoFechar: () => void;
}

/**
 * O modal pequeno de temas, aberto pelo menu do usuário. Escolher aplica na
 * hora — a pessoa vê o resultado atrás do modal e fecha quando quiser.
 *
 * `role="radiogroup"`/`radio`: é uma escolha entre opções exclusivas, e o
 * leitor de tela anuncia "Rosa, botão de opção, 3 de 3, marcado".
 */
export function SeletorTema({ aberto, atual, aoEscolher, aoFechar }: Props): React.JSX.Element | null {
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Tema" tamanho="pequeno">
      <div className="modal__conteudo seletor-tema" role="radiogroup" aria-label="Tema da interface">
        {OPCOES_TEMA.map((o) => (
          <button
            key={o.tema}
            type="button"
            role="radio"
            aria-checked={atual === o.tema}
            className={`seletor-tema__opcao${atual === o.tema ? ' seletor-tema__opcao--ativa' : ''}`}
            onClick={() => aoEscolher(o.tema)}
          >
            <span className="seletor-tema__amostra" aria-hidden="true" style={{ background: o.cores[0] }}>
              <span style={{ background: o.cores[1] }} />
              <span style={{ background: o.cores[2] }} />
            </span>
            <span className="seletor-tema__texto">
              <strong>{o.nome}</strong>
              <small>{o.descricao}</small>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
