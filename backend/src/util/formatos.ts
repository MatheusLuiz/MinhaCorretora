/** Formatação de CPF/CNPJ e telefone nas planilhas (a mesma da tela). */
export function documentoFormatado(doc: string): string {
  const s = doc.replace(/[^0-9A-Za-z]/g, '');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  if (s.length === 14) return s.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\w{2})$/, '$1.$2.$3/$4-$5');
  return doc;
}
export function telefoneFormatado(numero: string | null): string {
  if (!numero) return '';
  const d = numero.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return numero;
}

/**
 * Texto para LOG sem CPF/CNPJ inteiro: cada sequência de 8+ dígitos (com ou sem . - / ou %2F) vira 529***25.
 * Ex.: /api/documentos/cpf/52998224725 → /api/documentos/cpf/529***25.
 */
export function mascararDocumentos(texto: string): string {
  return texto.replace(/\d(?:[\d.-]|%2F|\/){6,}\d/gi, (m) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(m)) return m; // data (2026-11-05), não documento
    const d = m.replace(/\D|%2F/gi, '');
    return d.length >= 8 ? `${d.slice(0, 3)}***${d.slice(-2)}` : m;
  });
}
