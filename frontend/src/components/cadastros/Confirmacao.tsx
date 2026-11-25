'use client';

import { Modal } from '@/components/Modal';

/** Pergunta "tem certeza?" antes de uma ação que não dá para desfazer (excluir). */
export function Confirmacao({
  aberto,
  titulo,
  mensagem,
  rotuloConfirmar = 'Excluir',
  perigoso = true,
  ocupado = false,
  erro,
  aoConfirmar,
  aoCancelar,
}: {
  aberto: boolean;
  titulo: string;
  mensagem: React.ReactNode;
  rotuloConfirmar?: string;
  perigoso?: boolean;
  ocupado?: boolean;
  erro?: string | null;
  aoConfirmar: () => void;
  aoCancelar: () => void;
}): React.JSX.Element {
  return (
    <Modal aberto={aberto} aoFechar={aoCancelar} titulo={titulo} tamanho="pequeno">
      <div className="modal__conteudo">
        <p className="cad-confirmacao__texto">{mensagem}</p>
        {erro && (
          <p className="alerta alerta--erro" role="alert">
            {erro}
          </p>
        )}
        <div className="cad-acoes-form">
          <button type="button" className="botao botao--discreto" onClick={aoCancelar} disabled={ocupado}>
            Cancelar
          </button>
          <button type="button" className={`botao ${perigoso ? 'botao--perigo' : 'botao--primario'}`} onClick={aoConfirmar} disabled={ocupado}>
            {ocupado ? 'Aguarde…' : rotuloConfirmar}
          </button>
        </div>
      </div>
    </Modal>
  );
}
