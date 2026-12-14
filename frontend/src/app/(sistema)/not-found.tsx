import Link from 'next/link';

import { CabecalhoPainel } from '@/components/Titulo';

/** Endereço que não é tela do sistema (01/12/2026): fica dentro do sistema, com o menu, em vez do 404 padrão do Next. */
export default function TelaNaoEncontrada(): React.JSX.Element {
  return (
    <div className="painel painel--tela">
      <CabecalhoPainel titulo="Página não encontrada" />
      <section className="cartao">
        <p className="alerta alerta--aviso">Este endereço não existe ou a tela mudou de lugar. Use o menu ao lado ou volte para o início.</p>
        <p>
          <Link href="/" className="botao botao--primario">
            Ir para o início
          </Link>
        </p>
      </section>
    </div>
  );
}
