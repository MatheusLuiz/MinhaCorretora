/** Id vindo da tela/URL: inteiro positivo, ou null (vazio, texto, zero, negativo, fração). */
export function idPositivo(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}
