import { createAuthClient } from 'better-auth/react';

/**
 * Cliente do Better Auth para os componentes (login, logout, sessão).
 * Sem baseURL: usa a mesma origem (/api/auth/*), que o Next repassa ao backend.
 *
 *   await authClient.signIn.email({ email, password });
 *   await authClient.signOut();
 *   const { data: sessao } = authClient.useSession();
 */
export const authClient = createAuthClient();
