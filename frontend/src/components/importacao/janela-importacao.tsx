'use client';

import { Modal } from '@/components/Modal';
import { EtapaAndamento, EtapaFim, EtapaPrevia } from './etapas-importacao';
import type { ContextoPainelImportacao } from './use-painel-importacao';

/**
 * Janela única da importação (usuário, 01/12/2026): lendo → prévia (Cancelar / Importar) → andamento → fim.
 * Cada etapa desenha o seu miolo (etapas-importacao.tsx).
 */
export function JanelaImportacao({ p }: { p: ContextoPainelImportacao }): React.JSX.Element {
  const { janela, fecharJanela, tituloJanela, descJanela, final, fimComissao } = p;
  return (
    <Modal
      aberto={janela !== null}
      aoFechar={fecharJanela}
      titulo={tituloJanela}
      descricao={descJanela}
      tamanho={janela === 'fim' && final?.resultado && !fimComissao ? 'largo' : 'medio'}
    >
      <div className="modal__conteudo importacao__janela">
        {janela === 'lendo' && (
          <div className="importacao__etapa" role="status" aria-live="polite">
            <strong>Lendo e conferindo o arquivo…</strong>
            <div className="importacao__barra importacao__barra--indeterminada">
              <span />
            </div>
            <span className="texto-discreto">Nada é gravado nesta etapa.</span>
          </div>
        )}
        {janela === 'previa' && <EtapaPrevia p={p} />}
        {janela === 'andamento' && <EtapaAndamento p={p} />}
        {janela === 'fim' && <EtapaFim p={p} />}
      </div>
    </Modal>
  );
}
