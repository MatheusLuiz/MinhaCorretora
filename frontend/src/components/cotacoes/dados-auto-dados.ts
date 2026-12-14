/** Veículo e perfil da cotação de Auto: tipos, opções dos selects e máscaras (CPF, placa). */
import { soDigitos } from '@/lib/texto';

export interface Dados {
  placa: string;
  chassi: string;
  renavam: string;
  fipeTipo: 'carros' | 'motos' | 'caminhoes';
  fipeCodigo: string;
  fipeValor: number | null;
  fipeReferencia: string;
  marca: string;
  modelo: string;
  anoFabricacao: number | null;
  anoModelo: number | null;
  combustivel: string;
  cor: string;
  zeroKm: boolean;
  blindado: boolean;
  kitGas: boolean;
  cepPernoite: string;
  uso: 'particular' | 'aplicativo' | 'comercial';
  condutorESegurado: boolean;
  condutorNome: string;
  condutorCpf: string;
  condutorNascimento: string;
  condutorSexo: string;
  condutorEstadoCivil: string;
  garagemCasa: '' | 'sim' | 'nao';
  garagemTrabalho: '' | 'sim' | 'nao' | 'nao_usa';
  jovemCondutor: boolean | null;
  fonte: 'manual' | 'fipe' | 'consulta';
  /** Outros condutores além do principal (usuário, 24/11/2026). */
  condutores: Condutor[];
}

export interface Condutor {
  nome: string;
  cpf: string;
  nascimento: string;
  sexo: string;
  estadoCivil: string;
  /** filho / conjuge / pai_mae / irmao / outro */
  relacao: string;
}
export const CONDUTOR_VAZIO: Condutor = { nome: '', cpf: '', nascimento: '', sexo: '', estadoCivil: '', relacao: '' };
/** Idade hoje a partir de "AAAA-MM-DD" (null se vazio). */
export const idade = (nasc: string): number | null => {
  const m = nasc.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const h = new Date();
  let i = h.getFullYear() - Number(m[1]);
  if (h.getMonth() + 1 < Number(m[2]) || (h.getMonth() + 1 === Number(m[2]) && h.getDate() < Number(m[3]))) i--;
  return i;
};

export interface Resposta {
  cotacaoId: number;
  status: string;
  ramo: string;
  editavel: boolean;
  cepCliente: string | null;
  dados: (Dados & { atualizadoEm: string }) | null;
}

export interface Opcao {
  codigo: string;
  nome: string;
}

export const VAZIO: Dados = {
  placa: '',
  chassi: '',
  renavam: '',
  fipeTipo: 'carros',
  fipeCodigo: '',
  fipeValor: null,
  fipeReferencia: '',
  marca: '',
  modelo: '',
  anoFabricacao: null,
  anoModelo: null,
  combustivel: '',
  cor: '',
  zeroKm: false,
  blindado: false,
  kitGas: false,
  cepPernoite: '',
  uso: 'particular',
  condutorESegurado: true,
  condutorNome: '',
  condutorCpf: '',
  condutorNascimento: '',
  condutorSexo: '',
  condutorEstadoCivil: '',
  garagemCasa: '',
  garagemTrabalho: '',
  jovemCondutor: null,
  fonte: 'manual',
  condutores: [],
};

export const mascaraCpf = (s: string) =>
  soDigitos(s)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
export const mascaraPlaca = (s: string) => {
  const p = s
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 7);
  return p.length > 3 ? `${p.slice(0, 3)}-${p.slice(3)}` : p;
};
