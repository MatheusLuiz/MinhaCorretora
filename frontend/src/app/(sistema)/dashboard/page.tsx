import { redirect } from 'next/navigation';

import { minhasPermissoes } from '@/lib/api-servidor';

/**
 * Dashboard virou grupo na sidebar (usuário, 09/11/2026): cada dashboard tem a sua rota (/dashboard/producao, ...) e,
 * desde 07/12/2026, a sua permissão. /dashboard leva ao primeiro que o usuário pode ver.
 */
export default async function Dashboard(): Promise<never> {
  const eu = await minhasPermissoes();
  const primeiro = eu?.telas.find((t) => t.visualizar && t.codigo.startsWith('dashboard_') && t.rota);
  redirect(primeiro?.rota ?? '/');
}
