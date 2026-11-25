'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Novo atendimento agora é MODAL (usuário, 13/11/2026: "ele tem que abrir em forma de modal"): o menu
 * abre a modal direto. Este endereço antigo só leva para a lista com a modal aberta.
 */
export default function NovoAtendimento(): null {
  const router = useRouter();
  useEffect(() => router.replace('/atendimentos?novo=1'), [router]);
  return null;
}
