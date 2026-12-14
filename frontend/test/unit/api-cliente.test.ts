/** Cliente da API no navegador: corpo JSON, mensagens de erro em português e sessão expirada → login. */
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, ErroApi, mensagemDeErro } from '../../src/lib/api-cliente';

type Chamada = { url: string; init: RequestInit };
const chamadas: Chamada[] = [];
const navegacoes: string[] = [];

/** fetch falso: responde o que o teste mandar. */
function responder(status: number, corpo?: unknown) {
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return new Response(corpo === undefined ? null : JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
// window mínimo: a tela atual e a navegação (assign).
(globalThis as { window?: unknown }).window = {
  location: { pathname: '/cotacoes', search: '?cotacao=7', assign: (u: string) => navegacoes.push(u) },
};

afterEach(() => {
  chamadas.length = 0;
});

describe('api()', () => {
  it('GET sem corpo; POST manda JSON com content-type', async () => {
    responder(200, { ok: 1 });
    assert.deepEqual(await api('/api/x'), { ok: 1 });
    assert.equal(chamadas[0]!.init.method, 'GET');
    assert.equal(chamadas[0]!.init.body, undefined);
    await api('/api/y', { metodo: 'POST', corpo: { a: 1 } });
    assert.equal(chamadas[1]!.init.body, '{"a":1}');
    assert.deepEqual(chamadas[1]!.init.headers, { 'content-type': 'application/json' });
  });

  it('204 devolve undefined', async () => {
    responder(204);
    assert.equal(await api('/api/z', { metodo: 'DELETE' }), undefined);
  });

  it('erro: usa a mensagem do backend; sem ela, a padrão em português', async () => {
    responder(400, { erro: 'invalido', mensagem: 'Escolha o cliente.' });
    await assert.rejects(
      api('/api/a'),
      (e: unknown) => e instanceof ErroApi && e.status === 400 && e.message === 'Escolha o cliente.' && e.codigo === 'invalido',
    );
    responder(403, {});
    await assert.rejects(api('/api/a'), { message: 'Seu perfil não tem permissão para esta ação.' });
    responder(500, null);
    await assert.rejects(api('/api/a'), { message: 'Não foi possível concluir. Tente novamente.' });
  });

  it('sem conexão: mensagem própria (status 0)', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await assert.rejects(api('/api/a'), (e: unknown) => e instanceof ErroApi && e.status === 0 && /Sem conexão/.test(e.message));
  });

  it('401: vai para o login voltando para a tela atual, UMA vez só, e ainda lança o erro', async () => {
    responder(401, {});
    await assert.rejects(api('/api/a'), { message: 'Sua sessão expirou. Entre novamente.' });
    await assert.rejects(api('/api/b'));
    assert.deepEqual(navegacoes, ['/login?voltar=%2Fcotacoes%3Fcotacao%3D7']);
  });
});

describe('mensagemDeErro()', () => {
  it('Error → a mensagem; outra coisa → padrão', () => {
    assert.equal(mensagemDeErro(new Error('x')), 'x');
    assert.equal(mensagemDeErro('qualquer'), 'Não foi possível concluir. Tente novamente.');
  });
});
