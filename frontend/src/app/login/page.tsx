import type { Metadata } from 'next';

import { BotaoTemaLogin } from './botao-tema';
import { FormularioLogin } from './formulario-login';

export const metadata: Metadata = { title: 'Entrar — MinhaCorretora' };

export default function PaginaLogin() {
  return (
    <main className="login">
      <div className="login__cartao">
        <header className="login__cabecalho">
          {/* O logo É o título aqui, então carrega o <h1> junto pelo alt. */}
          <h1 className="login__marca">
            {/* eslint-disable-next-line @next/next/no-img-element -- PNG pequeno, mesmo comportamento do modelo */}
            <img src="/logo-minhacorretora.png" alt="MinhaCorretora" width={240} height={68} />
          </h1>
        </header>

        <FormularioLogin />

        <footer className="login__rodape login__rodape--tema">
          <BotaoTemaLogin />
        </footer>
      </div>
    </main>
  );
}
