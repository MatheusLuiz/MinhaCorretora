import { redirect } from 'next/navigation';

/**
 * Dashboard virou grupo na sidebar (usuário, 09/11/2026): cada dashboard tem
 * a sua rota (/dashboard/producao, ...). /dashboard leva ao de produção.
 */
export default function Dashboard(): never {
  redirect('/dashboard/producao');
}
