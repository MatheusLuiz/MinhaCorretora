/** Tratamento de texto digitado na tela (busca, máscaras). */

/** Só os dígitos: "529.982.247-25" → "52998224725". */
export const soDigitos = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** CEP enquanto digita: "80010000" → "80010-000". */
export const mascaraCep = (v: string): string =>
  soDigitos(v)
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, '$1-$2');

/** Para comparar em buscas: sem acento e minúsculo ("São José" → "sao jose"). */
export const normalizar = (v: string): string => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Iniciais das duas primeiras palavras: "Ana Maria Souza" → "AM" (avatar dos cartões). */
export const iniciais = (nome: string): string =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
