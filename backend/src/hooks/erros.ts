import type { FastifyInstance } from 'fastify';
import { ErroNegocio } from '../util/erros';
import { traduzirErroBanco } from '../util/erros-banco';

declare module 'fastify' {
  interface FastifyContextConfig {
    /**
     * Rotas que GRAVAM: nome do registro para traduzir erro do banco (duplicado, em uso...) em resposta
     * para a tela (util/erros-banco.ts). Ex.: { entidade: 'cliente' }.
     */
    entidade?: string;
    /** Duplicado com mensagem própria quando o erro cita o campo (ex.: CPF/CNPJ do cliente). */
    duplicado?: { padrao: RegExp; mensagem: string };
    /** Mensagem para falha inesperada (500 { erro: 'interno', mensagem }). Sem ela, vale o 500 padrão do Fastify. */
    falha?: string;
  }
}

/**
 * Tratador global de erros. Ordem:
 *  1. ErroNegocio → { erro: codigo, mensagem } com o status dele;
 *  2. rota com `entidade`: erro do banco traduzido (409 duplicado, 409 em uso, 400 regra do banco...);
 *  3. rota com `falha`: erro inesperado → 500 { erro: 'interno', mensagem: falha } (e vai para o log);
 *  4. erro do Fastify com status 4xx (corpo grande, JSON inválido...): resposta padrão do Fastify;
 *  5. qualquer outro: 500 { erro: 'interno', mensagem genérica } — o detalhe vai só para o log.
 * Registrar ANTES das rotas (os plugins herdam o tratador no registro).
 */
export function registrarTratadorDeErros(app: FastifyInstance) {
  app.setErrorHandler(async (erro, request, reply) => {
    if (erro instanceof ErroNegocio) return reply.code(erro.status).send({ erro: erro.codigo, mensagem: erro.message });

    const config = request.routeOptions.config;
    if (config.entidade) {
      const t = traduzirErroBanco(erro, config.entidade);
      if (t) {
        const d = config.duplicado;
        if (d && t.status === 409 && t.corpo.erro === 'duplicado' && d.padrao.test(JSON.stringify(erro) + String(erro))) {
          return reply.code(409).send({ erro: 'duplicado', mensagem: d.mensagem });
        }
        return reply.code(t.status).send(t.corpo);
      }
    }
    const status = (erro as { statusCode?: number }).statusCode;
    if (config.falha && !status) {
      request.log.error({ err: erro }, config.falha);
      return reply.code(500).send({ erro: 'interno', mensagem: config.falha });
    }
    // Erro do próprio Fastify com status de cliente (corpo grande demais, JSON inválido, tipo de conteúdo): resposta padrão.
    if (status && status >= 400 && status < 500) throw erro;
    // Inesperado (revisão de segurança, 01/12/2026): o detalhe (SQL, tabelas, caminhos) fica SÓ no log; o
    // padrão do Fastify mandava a mensagem interna para o navegador.
    request.log.error({ err: erro }, 'erro inesperado');
    return reply.code(500).send({ erro: 'interno', mensagem: MENSAGEM_FALHA });
  });
}

const MENSAGEM_FALHA = 'Não foi possível concluir. Tente novamente.';
