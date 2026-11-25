'use client';

import { FormAtendimento } from '@/components/atendimentos/FormAtendimento';
import { Modal } from '@/components/Modal';

/**
 * "Novo atendimento" em MODAL (usuário, 13/11/2026: "ele tem que abrir em forma de modal"). Aberto pelo
 * menu Atendimentos › Novo atendimento (sidebar) e pelo "+ Novo atendimento" da lista.
 */
export function ModalNovoAtendimento({
  aberto,
  aoFechar,
  aoCriar,
}: {
  aberto: boolean;
  aoFechar: () => void;
  aoCriar: (a: { id: number }) => void;
}): React.JSX.Element {
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Novo atendimento"
      descricao="Só para cliente com produto ativo (apólice vigente); o sinistro, se houver, é aberto junto"
      tamanho="largo"
      alturaFixa
    >
      {aberto && <FormAtendimento aoCancelar={aoFechar} aoCriar={aoCriar} />}
    </Modal>
  );
}
