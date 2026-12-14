import type { FastifyInstance } from 'fastify';
import { auth } from '../config/auth';
import { headersWeb } from '../hooks/permissao';

/**
 * Rota pega-tudo do Better Auth (padrão da documentação oficial para
 * Fastify): converte a requisição do Fastify num Request da Web API,
 * entrega ao auth.handler e devolve a resposta.
 */
export async function rotasAuth(app: FastifyInstance) {
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(request, reply) {
      const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
      const req = new Request(url.toString(), {
        method: request.method,
        headers: headersWeb(request),
        ...(request.body ? { body: JSON.stringify(request.body) } : {}),
      });

      const resposta = await auth.handler(req);

      reply.status(resposta.status);
      resposta.headers.forEach((valor, nome) => {
        if (nome.toLowerCase() !== 'set-cookie') reply.header(nome, valor);
      });
      // Pode haver mais de um cookie; getSetCookie() não junta num só.
      const cookies = resposta.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies);

      return reply.send(resposta.body ? await resposta.text() : null);
    },
  });
}
