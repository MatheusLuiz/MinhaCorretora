import { prisma } from '../config/prisma';

export type EventoAcesso = 'login' | 'logout' | 'falha_login' | 'acesso_negado';

/** Extrai o IP do cliente dos cabeçalhos (o frontend repassa via x-forwarded-for). */
export function ipDosHeaders(headers?: Headers | null): string | null {
  if (!headers) return null;
  const encaminhado = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = encaminhado || headers.get('x-real-ip') || null;
  // A coluna é inet: só aceita IP válido. Descarta qualquer outra coisa.
  return ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null;
}

/**
 * Grava em auditoria.log_acesso. Nunca lança erro: falha ao gravar log
 * não pode impedir login/logout. O erro vai para o console do servidor.
 */
export async function registrarAcesso(dados: {
  evento: EventoAcesso;
  usuarioId?: string | null;
  email?: string | null;
  headers?: Headers | null;
  detalhe?: string | null;
}): Promise<void> {
  try {
    await prisma.log_acesso.create({
      data: {
        evento: dados.evento,
        usuario_id: dados.usuarioId ?? null,
        email: dados.email?.toLowerCase() ?? null,
        ip: ipDosHeaders(dados.headers),
        user_agent: dados.headers?.get('user-agent')?.slice(0, 500) ?? null,
        detalhe: dados.detalhe?.slice(0, 1000) ?? null,
      },
    });
  } catch (erro) {
    console.error('[log_acesso] falha ao gravar', dados.evento, erro);
  }
}
