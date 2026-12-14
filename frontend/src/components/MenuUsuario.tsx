'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Icone } from '@/components/Icone';
import { OPCOES_TEMA, SeletorTema } from '@/components/SeletorTema';
import { api } from '@/lib/api-cliente';
import { authClient } from '@/lib/auth-client';
import { aplicarTema, ehTemaVisivel, gravarTema, lerTema, observarTemaDoSistema, temaEfetivo, tirarTemaDoLogin, type TemaVisivel } from '@/lib/tema';

export interface UsuarioDoMenu {
  nome: string;
  email: string;
  perfil: string | null;
  /** Tema salvo no cadastro (preferência do usuário); null = ainda não escolheu. */
  tema: string | null;
}

/**
 * Nome do usuário com menu suspenso (modelo do projeto antigo).
 *
 *  • fecha ao clicar fora (`pointerdown` cobre clique e toque);
 *  • fecha no `Esc` devolvendo o foco ao gatilho;
 *  • `aria-expanded` no gatilho para o leitor de tela.
 */
export function MenuUsuario({ usuario }: { usuario: UsuarioDoMenu }): React.JSX.Element {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  // 'claro' no servidor; o valor real (localStorage/sistema) entra após montar,
  // para o HTML do servidor e o do navegador coincidirem.
  const [tema, setTema] = useState<TemaVisivel>('claro');
  const [seletorTema, setSeletorTema] = useState(false);

  const container = useRef<HTMLDivElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Tema é PREFERÊNCIA DO USUÁRIO (04/12/2026): o escolhido na tela de login vira a preferência; senão vale o
    // salvo no cadastro; sem nada salvo, a escolha que já estava neste computador sobe para o cadastro.
    const doLogin = tirarTemaDoLogin();
    const salvo = ehTemaVisivel(usuario.tema) ? usuario.tema : null;
    const local = lerTema();
    if (doLogin) {
      if (doLogin !== salvo) salvarNoCadastro(doLogin);
    } else if (salvo) {
      if (salvo !== local) {
        aplicarTema(salvo);
        gravarTema(salvo);
      }
    } else if (local !== 'sistema') salvarNoCadastro(local);

    // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza com localStorage, que só existe no navegador
    setTema(temaEfetivo());
    // Enquanto a pessoa não escolheu, o Windows manda; depois da escolha, não.
    if (lerTema() !== 'sistema') return;
    return observarTemaDoSistema(() => setTema(temaEfetivo()));
  }, [usuario.tema]);

  function escolherTema(proximo: TemaVisivel): void {
    setTema(proximo);
    aplicarTema(proximo);
    gravarTema(proximo);
    salvarNoCadastro(proximo);
  }

  async function sair(): Promise<void> {
    await authClient.signOut();
    router.replace('/login');
    router.refresh();
  }

  useEffect(() => {
    if (!aberto) return;

    function aoApontar(evento: PointerEvent): void {
      if (!container.current?.contains(evento.target as Node)) setAberto(false);
    }

    function aoTeclar(evento: KeyboardEvent): void {
      if (evento.key === 'Escape') {
        setAberto(false);
        gatilho.current?.focus();
      }
    }

    document.addEventListener('pointerdown', aoApontar);
    document.addEventListener('keydown', aoTeclar);
    return () => {
      document.removeEventListener('pointerdown', aoApontar);
      document.removeEventListener('keydown', aoTeclar);
    };
  }, [aberto]);

  return (
    <div className="menu-usuario" ref={container}>
      <SeletorTema aberto={seletorTema} atual={tema} aoEscolher={escolherTema} aoFechar={() => setSeletorTema(false)} />

      <button
        ref={gatilho}
        type="button"
        className={`menu-usuario__gatilho${aberto ? ' menu-usuario__gatilho--aberto' : ''}`}
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        aria-haspopup="menu"
      >
        <span className="menu-usuario__dados">
          <strong>{usuario.nome}</strong>
          <small>{usuario.perfil ?? 'Sem perfil'}</small>
        </span>

        <span className="menu-usuario__avatar" aria-hidden="true">
          {iniciais(usuario.nome)}
        </span>

        <span className={`menu-usuario__seta${aberto ? ' menu-usuario__seta--aberta' : ''}`}>
          <Icone nome="seta" tamanho={13} />
        </span>
      </button>

      {aberto && (
        <div className="menu-usuario__painel" role="menu">
          <header className="menu-usuario__cabecalho">
            <span className="menu-usuario__avatar menu-usuario__avatar--grande" aria-hidden="true">
              {iniciais(usuario.nome)}
            </span>
            <span className="menu-usuario__identidade">
              <strong>{usuario.nome}</strong>
              <small>{usuario.email}</small>
            </span>
          </header>

          <div className="menu-usuario__grupo">
            {/* Meu acesso saiu do menu (usuário, 07/12/2026: "ele não deve existir") */}
            {/* Trocar senha (07/12/2026): troca voluntária; a obrigatória (senha provisória) continua depois do login */}
            <Link href="/trocar-senha" className="menu-usuario__item" role="menuitem" onClick={() => setAberto(false)}>
              <Icone nome="perfis" tamanho={16} />
              Trocar senha
            </Link>
            <button
              type="button"
              className="menu-usuario__item"
              role="menuitem"
              onClick={() => {
                setAberto(false);
                setSeletorTema(true);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z" />
                <circle cx="7.5" cy="11.5" r="1" />
                <circle cx="10.5" cy="7.5" r="1" />
                <circle cx="15" cy="8" r="1" />
              </svg>
              Tema
              <small className="menu-usuario__valor">{OPCOES_TEMA.find((o) => o.tema === tema)?.nome}</small>
            </button>
          </div>

          <div className="menu-usuario__grupo">
            <button type="button" className="menu-usuario__item menu-usuario__item--sair" role="menuitem" onClick={() => void sair()}>
              <Icone nome="sair" tamanho={16} />
              Sair
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Grava o tema no cadastro do usuário. Falhou (sem rede)? A escolha continua valendo neste computador. */
function salvarNoCadastro(tema: TemaVisivel): void {
  api('/api/preferencias/tema', { metodo: 'PUT', corpo: { tema } }).catch(() => {});
}

function iniciais(nome: string | undefined): string {
  if (!nome) return '?';
  const partes = nome.trim().split(/\s+/);
  const primeira = partes[0]?.[0] ?? '';
  const ultima = partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : '';
  return (primeira + ultima).toUpperCase();
}
