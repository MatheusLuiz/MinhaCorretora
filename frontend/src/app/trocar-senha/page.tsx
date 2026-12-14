import { Suspense } from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { minhasPermissoes } from '@/lib/api-servidor';

import { FormularioTrocaSenha } from './formulario-troca';

export const metadata: Metadata = { title: 'Trocar a senha — MinhaCorretora' };

/**
 * Troca da senha PROVISÓRIA (usuário, 04/12/2026: "ao fazer o login a primeira vez ele não está pedindo para fazer a
 * alteração de senha"). Usuário criado ou com senha redefinida pelo administrador cai aqui depois do login e só usa o
 * sistema depois de trocar. Mesmo visual da tela de login. Desde 07/12/2026 também a troca VOLUNTÁRIA, pelo menu do
 * usuário (Trocar senha): aí dá para voltar sem trocar.
 */
export default function PaginaTrocarSenha() {
  return (
    <main className="login">
      <div className="login__cartao">
        <Suspense fallback={<p className="texto-discreto">Carregando…</p>}>
          <Conteudo />
        </Suspense>
      </div>
    </main>
  );
}

async function Conteudo() {
  const eu = await minhasPermissoes();
  if (!eu) redirect('/login');
  const provisoria = eu.usuario.trocarSenha;

  return (
    <>
      <header className="login__cabecalho">
        <h1>{provisoria ? 'Crie a sua senha' : 'Trocar a senha'}</h1>
        <p>
          {provisoria
            ? `Olá, ${eu.usuario.nome.split(' ')[0]}. Você entrou com uma senha provisória. Para continuar, escolha uma senha só sua.`
            : 'Informe a senha atual e escolha a nova. As suas outras sessões abertas serão encerradas.'}
        </p>
      </header>
      <FormularioTrocaSenha provisoria={provisoria} />
    </>
  );
}
