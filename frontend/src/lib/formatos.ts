/** Formatação para exibição (pt-BR). */

export function formatarDocumento(doc: string): string {
  const s = doc.replace(/[^0-9A-Za-z]/g, '');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  if (s.length === 14) return s.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\w{2})$/, '$1.$2.$3/$4-$5');
  return doc;
}

export function formatarTelefone(numero: string | null): string {
  if (!numero) return '';
  const d = numero.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return numero;
}

/** "2026-10-31" -> "31/10/2026" */
export const formatarData = (iso: string | null): string => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const formatarMoeda = (v: number): string => moeda.format(v);

const inteiroBR = new Intl.NumberFormat('pt-BR');
export const formatarInteiro = (v: number): string => inteiroBR.format(v);
