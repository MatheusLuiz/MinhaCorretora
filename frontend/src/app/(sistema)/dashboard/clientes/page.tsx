import { redirect } from 'next/navigation';

/** O dashboard de clientes virou o de PRODUÇÃO (usuário, 11/11/2026): o endereço antigo leva ao novo. */
export default function DashboardClientes(): never {
  redirect('/dashboard/producao');
}
