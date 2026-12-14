import { NextResponse, type NextRequest } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

/**
 * Verificação OTIMISTA: só confere se existe cookie de sessão e manda
 * para /login se não houver. NÃO valida a sessão nem permissões — quem
 * decide de verdade é o backend (exigirLogin/exigirPermissao), que
 * responde 401/403 em cada rota da API.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const url = new URL('/login', request.url);
    url.searchParams.set('voltar', request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Tudo, exceto: login, /api (vai para o backend), arquivos do Next e
  // ARQUIVOS ESTÁTICOS (qualquer caminho com extensão: .png, .ico, .svg...).
  // Sem essa última exceção, o logo da tela de login era redirecionado para
  // /login por falta de sessão e a imagem não carregava.
  matcher: ['/((?!login|api|_next/static|_next/image|.*\\..*).*)'],
};
