'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { api, ErroApi } from '@/lib/api-cliente';
import { authClient } from '@/lib/auth-client';
import { erroDaSenha } from '@/lib/regra-senha';
import { DicasSenha } from '@/components/DicasSenha';

/** provisoria = troca obrigatória depois do login; senão, troca voluntária pelo menu do usuário (dá para voltar). */
export function FormularioTrocaSenha({ provisoria }: { provisoria: boolean }): React.JSX.Element {
  const router = useRouter();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErro(null);
    const fora = erroDaSenha(nova);
    if (fora) return setErro(fora);
    if (nova !== repetida) return setErro('A confirmação não é igual à nova senha.');
    if (nova === atual) return setErro(`A nova senha precisa ser diferente da ${provisoria ? 'provisória' : 'atual'}.`);

    setEnviando(true);
    try {
      await api('/api/minha-senha', { metodo: 'PUT', corpo: { senhaAtual: atual, novaSenha: nova } });
      // Navegação completa: o roteador do Next guarda o redirecionamento antigo de "/" para cá (senha provisória) e
      // voltava para esta tela mesmo com a senha já trocada (07/12/2026).
      window.location.replace('/');
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível trocar a senha. Tente de novo.');
      setEnviando(false);
    }
  }

  async function sair(): Promise<void> {
    await authClient.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <form method="post" onSubmit={(e) => void aoEnviar(e)} noValidate>
      <div className="campo">
        <label htmlFor="senha-atual">{provisoria ? 'Senha provisória' : 'Senha atual'}</label>
        <input
          id="senha-atual"
          type="password"
          value={atual}
          onChange={(e) => setAtual(e.target.value)}
          autoComplete="current-password"
          autoFocus
          required
          disabled={enviando}
          maxLength={128}
        />
      </div>

      <div className="campo">
        <label htmlFor="senha-nova">Nova senha</label>
        <input
          id="senha-nova"
          type="password"
          value={nova}
          onChange={(e) => setNova(e.target.value)}
          autoComplete="new-password"
          required
          disabled={enviando}
          minLength={12}
          maxLength={128}
          aria-describedby="senha-nova-ajuda"
        />
        <DicasSenha senha={nova} id="senha-nova-ajuda" />
      </div>

      <div className="campo">
        <label htmlFor="senha-repetida">Repita a nova senha</label>
        <input
          id="senha-repetida"
          type="password"
          value={repetida}
          onChange={(e) => setRepetida(e.target.value)}
          autoComplete="new-password"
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

      <button type="submit" className="botao botao--principal" disabled={enviando}>
        {enviando ? 'Salvando…' : provisoria ? 'Salvar e entrar' : 'Salvar nova senha'}
      </button>

      <footer className="login__rodape login__rodape--tema">
        {provisoria ? (
          <button type="button" className="login__tema" onClick={() => void sair()} disabled={enviando}>
            Sair
          </button>
        ) : (
          <button type="button" className="login__tema" onClick={() => router.back()} disabled={enviando}>
            Voltar sem trocar
          </button>
        )}
      </footer>
    </form>
  );
}
