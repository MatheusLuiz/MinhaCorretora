import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { exigirPermissao } from '../lib/permissao';

/**
 * Configurações › Auditoria. SOMENTE CONSULTA: os logs não podem ser
 * alterados nem excluídos (regra do banco: minhacorretora_app só tem SELECT/INSERT).
 */

const POR_PAGINA = 50;

function periodo(de?: string, ate?: string) {
  const f: Record<string, Date> = {};
  if (de && /^\d{4}-\d{2}-\d{2}$/.test(de)) f.gte = new Date(`${de}T00:00:00-03:00`);
  if (ate && /^\d{4}-\d{2}-\d{2}$/.test(ate)) f.lte = new Date(`${ate}T23:59:59.999-03:00`);
  return Object.keys(f).length ? f : undefined;
}

async function nomesDosUsuarios(ids: (string | null)[]) {
  const unicos = [...new Set(ids.filter((i): i is string => !!i))];
  if (!unicos.length) return new Map<string, string>();
  const us = await prisma.user.findMany({ where: { id: { in: unicos } }, select: { id: true, name: true, email: true } });
  return new Map(us.map((u) => [u.id, `${u.name} (${u.email})`]));
}

export async function rotasAuditoria(app: FastifyInstance) {
  const permissao = { preHandler: exigirPermissao('auditoria', 'visualizar') };

  app.get('/api/auditoria/tabelas', permissao, async () => {
    const t = await prisma.log_auditoria.findMany({ distinct: ['schema', 'tabela'], select: { schema: true, tabela: true }, orderBy: [{ schema: 'asc' }, { tabela: 'asc' }] });
    return t.map((x) => `${x.schema}.${x.tabela}`);
  });

  app.get('/api/auditoria/alteracoes', permissao, async (request) => {
    const q = request.query as { tabela?: string; usuario?: string; acao?: string; de?: string; ate?: string; pagina?: string };
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const where: Record<string, unknown> = {};
    if (q.tabela?.includes('.')) {
      const [schema, tabela] = q.tabela.split('.');
      Object.assign(where, { schema, tabela });
    }
    if (q.acao && ['INSERT', 'UPDATE', 'DELETE'].includes(q.acao)) where.acao = q.acao;
    const p = periodo(q.de, q.ate);
    if (p) where.data_hora = p;
    if (q.usuario?.trim()) {
      const us = await prisma.user.findMany({
        where: { OR: [{ name: { contains: q.usuario.trim(), mode: 'insensitive' } }, { email: { contains: q.usuario.trim(), mode: 'insensitive' } }] },
        select: { id: true },
      });
      where.usuario_id = { in: us.map((u) => u.id) };
    }
    const [itens, total] = await Promise.all([
      prisma.log_auditoria.findMany({ where, orderBy: { id: 'desc' }, skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
      prisma.log_auditoria.count({ where }),
    ]);
    const nomes = await nomesDosUsuarios(itens.map((i) => i.usuario_id));
    return {
      total, pagina, tamanhoPagina: POR_PAGINA,
      itens: itens.map((i) => ({ ...i, usuario: i.usuario_id ? nomes.get(i.usuario_id) ?? i.usuario_id : 'Sistema' })),
    };
  });

  app.get('/api/auditoria/acessos', permissao, async (request) => {
    const q = request.query as { evento?: string; busca?: string; de?: string; ate?: string; pagina?: string };
    const pagina = Math.max(1, Number(q.pagina) || 1);
    const where: Record<string, unknown> = {};
    if (q.evento && ['login', 'logout', 'falha_login', 'acesso_negado'].includes(q.evento)) where.evento = q.evento;
    if (q.busca?.trim()) where.email = { contains: q.busca.trim(), mode: 'insensitive' };
    const p = periodo(q.de, q.ate);
    if (p) where.data_hora = p;
    const [itens, total] = await Promise.all([
      prisma.log_acesso.findMany({ where, orderBy: { id: 'desc' }, skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
      prisma.log_acesso.count({ where }),
    ]);
    return { total, pagina, tamanhoPagina: POR_PAGINA, itens };
  });
}
