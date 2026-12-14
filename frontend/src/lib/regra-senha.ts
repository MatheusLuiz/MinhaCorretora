/**
 * Regra de senha (usuário, 07/12/2026): no mínimo 12 caracteres, com letra maiúscula, letra minúscula, número e
 * caractere especial. O backend valida a mesma lista (backend/src/services/usuarios.ts, REGRAS_SENHA); aqui serve para
 * as dicas da tela e para avisar antes de enviar.
 */
export const REGRAS_SENHA: { rotulo: string; ok: (s: string) => boolean }[] = [
  { rotulo: 'No mínimo 12 caracteres', ok: (s) => s.length >= 12 },
  { rotulo: 'Uma letra maiúscula', ok: (s) => /\p{Lu}/u.test(s) },
  { rotulo: 'Uma letra minúscula', ok: (s) => /\p{Ll}/u.test(s) },
  { rotulo: 'Um número', ok: (s) => /\d/.test(s) },
  { rotulo: 'Um caractere especial (ex.: ! @ # $ % - _)', ok: (s) => /[^\p{L}\p{N}\s]/u.test(s) },
];

/** O que falta na senha (vazio = cumpre a regra). */
export function faltasNaSenha(senha: string): string[] {
  return REGRAS_SENHA.filter((r) => !r.ok(senha)).map((r) => r.rotulo.toLowerCase());
}

/** Mensagem de erro pronta, ou null se a senha cumpre a regra. */
export function erroDaSenha(senha: string): string | null {
  const faltam = faltasNaSenha(senha);
  return faltam.length ? `A senha precisa ter: ${faltam.join(', ')}.` : null;
}

/** Senha provisória legível (sem 0/O, 1/l) que já cumpre a regra. */
export function gerarSenha(): string {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const s = `MinhaCorretora-${Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join('')}`;
    if (!faltasNaSenha(s).length) return s;
  }
}
