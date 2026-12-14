'use client';

import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { authClient } from '@/lib/auth-client';

const nadaAssinar = () => () => {};

export function FormularioLogin(): React.JSX.Element {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // O botão só libera depois que o JavaScript carregou. Antes disso, Entrar faria o envio
  // padrão do navegador, sem passar pelo Better Auth.
  // (false no HTML do servidor, true depois da hidratação)
  const pronto = useSyncExternalStore(
    nadaAssinar,
    () => true,
    () => false,
  );

  useEffect(() => {
    // Se a URL chegou com credenciais (envio antigo, link salvo), tira da barra e do histórico.
    const url = new URL(window.location.href);
    if (url.searchParams.has('senha') || url.searchParams.has('email')) {
      url.searchParams.delete('senha');
      url.searchParams.delete('email');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }, []);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);

    const { error } = await authClient.signIn.email({ email, password: senha });
    setEnviando(false);

    if (error) {
      // Mesma mensagem para e-mail inexistente e senha errada (não revela quem tem conta).
      setErro(
        error.status === 401
          ? 'E-mail ou senha inválidos.'
          : error.status === 403 && error.message
            ? error.message // ex.: "Usuário desabilitado. Procure o administrador do sistema."
            : error.status === 429
              ? // Bloqueio por e-mail (mensagem do backend, em português) ou limite por IP do Better Auth (em inglês).
                error.message?.startsWith('Muitas tentativas')
                ? error.message
                : 'Muitas tentativas de login. Aguarde um minuto e tente de novo.'
              : 'Não foi possível entrar. Verifique sua conexão.',
      );
      setSenha('');
      return;
    }

    // Volta para a página que o usuário tentou abrir (só caminhos internos).
    const voltar = new URLSearchParams(window.location.search).get('voltar');
    router.replace(voltar && voltar.startsWith('/') && !voltar.startsWith('//') ? voltar : '/');
    router.refresh();
  }

  return (
    // method="post": mesmo se o JavaScript não carregar, o navegador nunca põe e-mail e senha na URL.
    <form method="post" onSubmit={(e) => void aoEnviar(e)} noValidate>
      <div className="campo">
        <label htmlFor="email">E-mail</label>
        <input
          id="email"
          name="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          autoFocus
          required
          disabled={enviando}
          maxLength={254}
        />
      </div>

      <div className="campo">
        <label htmlFor="senha">Senha</label>
        <input
          id="senha"
          name="senha"
          type="password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          autoComplete="current-password"
          required
          disabled={enviando}
          maxLength={128}
        />
      </div>

      {erro && (
        <p className="alerta alerta--erro" role="alert" aria-live="assertive">
          {erro}
        </p>
      )}

      <button type="submit" className="botao botao--principal" disabled={!pronto || enviando}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}
