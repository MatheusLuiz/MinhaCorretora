/** Normalização dos dados dos relatórios: documento, telefone, estado civil, chassi/placa, diretor, funcionário pelo nome. */
import { chave } from '../../util/planilhas';
import { APELIDOS, NAO_PESSOA } from './de-para';

/** Diretor do cliente pelo grupo de produção do Quiver (".../DIRETORIA1") ou pela estrutura ("CLIENTES DIRETORIA2"). */
export function diretorDe(grupo: string, estrutura: string): 'Diretoria 1' | 'Diretoria 2' | null {
  const m = /[./](DIRETORIA1|DIRETORIA2)\b/.exec(grupo) ?? /CLIENTES (DIRETORIA1|DIRETORIA2)/.exec(estrutura);
  return m ? (m[1] === 'DIRETORIA1' ? 'Diretoria 1' : 'Diretoria 2') : null;
}

/** Chassi do Teleport: maiúsculo, só letras e números (11 a 20). */
export function chassiDe(s: string | undefined): string | null {
  const c = (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length >= 11 && c.length <= 20 ? c : null;
}

/** Placa do Teleport (antiga ou Mercosul); "A/C" (a confirmar, carro zero) = sem placa. */
export function placaDe(s: string | undefined): string | null {
  const p = (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(p) ? p : null;
}

export function documento(bruto: string, tipo: 'PF' | 'PJ'): string {
  let d = bruto.replace(/\D/g, '');
  if (tipo === 'PJ' && d.length === 15 && d.startsWith('0')) d = d.slice(1); // Quiver: 3 dígitos na raiz
  return d.padStart(tipo === 'PF' ? 11 : 14, '0');
}

export function telefone(bruto: string): string | null {
  let d = (bruto ?? '').replace(/\D/g, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (!/^[1-9][0-9][0-9]{8,9}$/.test(d)) return null;
  if (d.length === 11 && d[2] !== '9') return null;
  if (/^(\d)\1+$/.test(d.slice(2))) return null;
  return d;
}
export const tipoTelefone = (n: string, comercial: boolean) => (comercial ? 'comercial' : n.length === 11 || /[6-9]/.test(n[2]!) ? 'celular' : 'fixo');

export const emailValido = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

export function estadoCivil(s: string): string | null {
  const k = chave(s);
  if (!k) return null;
  if (k === 'C' || k.startsWith('CASAD')) return 'casado';
  if (k === 'S' || k.startsWith('SOLTEIR')) return 'solteiro';
  if (k === 'V' || k.startsWith('VIUV')) return 'viuvo';
  if (k === 'D' || k.startsWith('DIVORCI')) return 'divorciado';
  if (k.startsWith('SEPARAD') || k === 'J') return 'separado';
  if (k.startsWith('UNIAO') || k.startsWith('CONVIV') || k === 'U' || k === 'M') return 'uniao_estavel';
  return null;
}

export const maisUmDia = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);
export const data = (d: string) => new Date(`${d}T00:00:00Z`);

// ───────────────────────────── pessoas da corretora ─────────────────────────────

export interface Func {
  nome: string;
  chave: string;
  email: string | null;
  cargo: string | null;
  nascimento: string | null;
  planilha: boolean;
  id?: number;
}

/** O candidato ("ANA S.", "Ana Silva", "VICTORIA CA.") é esta pessoa? */
export function bate(candidato: string, nome: string): boolean {
  const c = candidato
    .split(' ')
    .map((t) => t.replace(/\.$/, ''))
    .filter((t) => t && !['DE', 'DA', 'DO', 'DAS', 'DOS', 'E'].includes(t));
  const n = nome.split(' ');
  if (!c.length || c[0] !== n[0]) return false;
  if (c.every((t) => n.some((x) => x.startsWith(t)))) return true;
  return c.length >= 3 && c[c.length - 1] === n[n.length - 1]; // primeiro + último iguais (MARIANA × MARIANNA)
}
export function acharFuncionario(funcs: Func[], texto: string): Func | null {
  let k = chave(texto)
    .replace(/\s*-\s*\d+$/, '')
    .trim();
  if (!k || NAO_PESSOA.test(k)) return null;
  k = APELIDOS[k] ?? k;
  const exato = funcs.find((f) => f.chave === k);
  if (exato) return exato;
  const achados = funcs.filter((f) => bate(k, f.chave));
  return achados.length === 1 ? achados[0]! : null;
}
