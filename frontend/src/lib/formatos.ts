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

/** R$ com centavos: "R$ 1.234,56" (formatarMoeda é sem centavos, para os dashboards). */
const moedaCentavos = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatarMoedaCentavos = (v: number): string => moedaCentavos.format(v);

/** 12.345 → "12,3%" (uma casa, vírgula). */
export const porcento = (v: number): string => `${v.toFixed(1).replace('.', ',')}%`;
/** Parte do total em %: (3, 8) → "37,5%"; total vazio ou zero → "—". */
export const formatarPercentual = (parte: number, total: number | undefined): string => (total ? porcento((parte / total) * 100) : '—');

export const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-12" → "Dezembro/2026" */
export const mesAno = (aaaamm: string): string => `${NOMES_MES[Number(aaaamm.slice(5, 7)) - 1]}/${aaaamm.slice(0, 4)}`;
/** "2026-10" → "out/2026" */
export const mesAnoCurto = (aaaamm: string): string => `${MESES_CURTOS[Number(aaaamm.slice(5, 7)) - 1]}/${aaaamm.slice(0, 4)}`;
/** Ciclo de produção 2026 → "Dez/2025 – Nov/2026" */
export const nomeCiclo = (ciclo: number): string => `Dez/${ciclo - 1} – Nov/${ciclo}`;

/** Data e hora: "01/12/2026 14:30". */
export const formatarDataHora = (iso: string): string => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};
/** Data e hora com segundos: "01/12/2026, 14:30:05" (auditoria). */
export const formatarDataHoraSegundos = (iso: string): string => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });

/** Hoje em São Paulo, "AAAA-MM-DD" (valor de <input type="date">). */
export const hojeIso = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** Opções de filtro em ordem alfabética (usuário, 09/12/2026: "os filtros em todas as dashboards em ordem alfabética").
 *  Só listas de nomes (Ver por, ramo, grupo, seguradora); mês, ano e ciclo seguem a ordem do calendário. */
export const emOrdemAlfabetica = <T>(lista: readonly T[], nome: (item: T) => string): T[] =>
  [...lista].sort((a, b) => nome(a).localeCompare(nome(b), 'pt-BR', { sensitivity: 'base' }));
