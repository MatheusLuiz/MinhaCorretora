import { prisma } from './prisma';

/**
 * Variáveis de controle (app.variavel_controle), mudadas em
 * Configurações › Sistema › Variáveis de controle. Lidas a cada uso
 * (são poucas e a consulta é por chave única): a mudança vale na hora.
 */
export const CONTROLES = {
  /** Consulta de CEP (e de município pelo código IBGE) por API externa. */
  CEP_API: 'cep_api_habilitada',
} as const;

export async function controleLigado(chave: string): Promise<boolean> {
  const v = await prisma.variavel_controle.findUnique({ where: { chave }, select: { valor: true } });
  return v?.valor === 'true';
}

export const cepApiHabilitada = () => controleLigado(CONTROLES.CEP_API);
