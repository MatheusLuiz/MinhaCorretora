import { prisma } from '../config/prisma';
import { comUsuario, type ContextoAuditoria } from '../util/auditoria';
import { ErroNegocio } from '../util/erros';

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

/** As variáveis para a tela (Configurações › Sistema). */
export async function listarControles() {
  const vs = await prisma.variavel_controle.findMany({ orderBy: { nome: 'asc' } });
  return vs.map((v) => ({ chave: v.chave, nome: v.nome, descricao: v.descricao, tipo: v.tipo, valor: v.valor === 'true', atualizadoEm: v.atualizado_em }));
}

/** Liga/desliga. As variáveis são criadas pelas migrations; aqui só o valor muda. */
export async function alterarControle(chave: string, valor: unknown, contexto: ContextoAuditoria) {
  if (typeof valor !== 'boolean') throw new ErroNegocio('Valor deve ser ligado ou desligado.');
  const existe = await prisma.variavel_controle.findUnique({ where: { chave }, select: { id: true } });
  if (!existe) throw new ErroNegocio('Variável de controle inexistente.', 404);
  await comUsuario(contexto, (tx) => tx.variavel_controle.update({ where: { chave }, data: { valor: String(valor) } }));
  return { ok: true };
}
