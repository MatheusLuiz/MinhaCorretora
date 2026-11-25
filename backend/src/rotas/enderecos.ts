import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { cepApiHabilitada } from '../lib/controles';
import { consultarCep, consultarMunicipioIbge, ErroEndereco } from '../lib/enderecos';
import { contextoDaRequisicao, exigirLogin, exigirPermissao } from '../lib/permissao';

function responder(reply: FastifyReply, request: FastifyRequest, erro: unknown) {
  if (erro instanceof ErroEndereco) return reply.code(erro.status).send({ erro: 'endereco', mensagem: erro.message });
  request.log.error({ err: erro }, 'falha em endereços');
  return reply.code(500).send({ erro: 'interno', mensagem: 'Não foi possível concluir. Tente novamente.' });
}

export async function rotasEnderecos(app: FastifyInstance) {
  // ───────────── Variáveis de controle (Configurações › Sistema) ─────────────

  /** Lista as variáveis. Logado: o frontend precisa saber, ex., se a consulta de CEP está ligada. */
  app.get('/api/controles', { preHandler: exigirLogin }, async () => {
    const vs = await prisma.variavel_controle.findMany({ orderBy: { nome: 'asc' } });
    return vs.map((v) => ({ chave: v.chave, nome: v.nome, descricao: v.descricao, tipo: v.tipo, valor: v.valor === 'true', atualizadoEm: v.atualizado_em }));
  });

  /** Liga/desliga. As variáveis são criadas pelas migrations; aqui só o valor muda. */
  app.put('/api/controles/:chave', { preHandler: exigirPermissao('variavel_controle', 'editar') }, async (request, reply) => {
    const chave = (request.params as { chave: string }).chave;
    const valor = (request.body as { valor?: unknown } | undefined)?.valor;
    if (typeof valor !== 'boolean') return reply.code(400).send({ erro: 'invalido', mensagem: 'Valor deve ser ligado ou desligado.' });
    const existe = await prisma.variavel_controle.findUnique({ where: { chave }, select: { id: true } });
    if (!existe) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Variável de controle inexistente.' });
    await comUsuario(contextoDaRequisicao(request), (tx) => tx.variavel_controle.update({ where: { chave }, data: { valor: String(valor) } }));
    return { ok: true };
  });

  // ───────────── Município pelo código IBGE ─────────────

  app.get('/api/enderecos/ibge/municipio/:codigo', { preHandler: exigirLogin }, async (request, reply) => {
    try {
      if (!(await cepApiHabilitada())) {
        return reply.code(409).send({ erro: 'desligada', mensagem: 'A consulta por API está desligada (Configurações › Sistema › Variáveis de controle).' });
      }
      const codigo = Number((request.params as { codigo: string }).codigo);
      if (!Number.isInteger(codigo) || codigo < 1000000 || codigo > 9999999) throw new ErroEndereco('O código IBGE do município tem 7 dígitos.');

      const naBase = await prisma.municipio.findUnique({ where: { codigo_ibge: codigo }, include: { estado: true } });
      const m = await consultarMunicipioIbge(codigo, request.sessao!.user.id);
      if (!m) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: `Código IBGE ${codigo} não encontrado no IBGE.` });

      const estado = await prisma.estado.findUnique({ where: { sigla: m.uf } });
      return {
        codigo: m.codigo,
        nome: m.nome,
        uf: m.uf,
        estadoId: estado?.id ?? null,
        estadoNome: estado?.nome ?? null,
        /** já existe na base (com este código) — o formulário de novo município avisa */
        jaCadastrado: naBase ? { id: naBase.id, nome: naBase.nome } : null,
      };
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });

  // ───────────── CEP ─────────────

  /**
   * Consulta de CEP (cadastro de cliente/logradouro).
   * ?registrar=0 = não cadastra o logradouro vindo da API (só devolve a sugestão).
   */
  app.get('/api/enderecos/cep/:cep', { preHandler: exigirLogin }, async (request, reply) => {
    try {
      const registrar = (request.query as { registrar?: string }).registrar !== '0';
      const r = await consultarCep((request.params as { cep: string }).cep, contextoDaRequisicao(request), registrar);
      if (!r) {
        const ligada = await cepApiHabilitada();
        return reply.code(404).send({
          erro: 'nao_encontrado',
          mensagem: ligada ? 'CEP não encontrado (nem no sistema, nem nas APIs de CEP).' : 'CEP não cadastrado no sistema (a consulta por API está desligada).',
        });
      }
      return r;
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });
}
