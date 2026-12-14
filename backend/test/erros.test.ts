/** Padrão de erros: tradução dos erros do banco e o tratador global (o que a tela recebe). */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { type FastifyInstance } from 'fastify';
import { registrarTratadorDeErros } from '../src/hooks/erros';
import { ErroNegocio } from '../src/util/erros';
import { traduzirErroBanco } from '../src/util/erros-banco';

/** Erro como o Prisma 7 com adapter entrega: código do Prisma por fora, SQLSTATE lá dentro. */
const erroPrisma = (code: string, interno: Record<string, unknown> = {}) =>
  Object.assign(new Error('Invalid prisma call'), { code, meta: { driverAdapterError: { cause: interno } } });

describe('traduzirErroBanco', () => {
  it('duplicado (P2002 / 23505) diz o campo quando reconhece', () => {
    assert.deepEqual(traduzirErroBanco(erroPrisma('P2002', { constraint: { fields: ['email'] } }), 'usuário'), {
      status: 409,
      corpo: { erro: 'duplicado', mensagem: 'Já existe usuário com esse e-mail.' },
    });
    assert.equal(traduzirErroBanco(erroPrisma('X', { originalCode: '23505' }))?.corpo.mensagem, 'Já existe um registro com esses dados.');
  });

  it('chave estrangeira: em uso ao excluir; referência inexistente ao gravar', () => {
    const emUso = traduzirErroBanco(erroPrisma('P2003', { originalMessage: 'update or delete on table violates foreign key' }), 'ramo');
    assert.equal(emUso?.status, 409);
    assert.equal(emUso?.corpo.erro, 'em_uso');
    assert.equal(traduzirErroBanco(erroPrisma('P2003'))?.corpo.erro, 'referencia_invalida');
  });

  it('CHECK conhecido tem mensagem própria; RAISE da trigger passa a mensagem', () => {
    assert.equal(traduzirErroBanco(erroPrisma('X', { originalCode: '23514', constraint: 'logradouro_cep_ck' }))?.corpo.mensagem, 'CEP deve ter 8 dígitos.');
    assert.deepEqual(traduzirErroBanco(erroPrisma('X', { originalCode: 'P0001', originalMessage: 'Apólice já baixada.' })), {
      status: 400,
      corpo: { erro: 'regra', mensagem: 'Apólice já baixada.' },
    });
  });

  it('não encontrado (P2025) e erro que não é do banco', () => {
    assert.deepEqual(traduzirErroBanco(erroPrisma('P2025'), 'cliente'), {
      status: 404,
      corpo: { erro: 'nao_encontrado', mensagem: 'Cliente não encontrado(a).' },
    });
    assert.equal(traduzirErroBanco(new Error('qualquer')), null);
  });
});

describe('tratador global', () => {
  let app: FastifyInstance;
  const falha = 'Não foi possível salvar. Tente novamente.';

  before(async () => {
    app = Fastify({ logger: false });
    registrarTratadorDeErros(app);
    const lanca = (e: unknown) => async () => {
      throw e;
    };
    app.get('/negocio', lanca(new ErroNegocio('Escolha o cliente.')));
    app.get('/negocio-404', lanca(new ErroNegocio('Não achei.', 404)));
    app.get('/banco', { config: { entidade: 'cliente' } }, lanca(erroPrisma('P2002', { constraint: { fields: ['nome'] } })));
    app.get(
      '/cpf',
      { config: { entidade: 'cliente', duplicado: { padrao: /cpf_cnpj/, mensagem: 'Já existe um cliente com este CPF/CNPJ.' } } },
      lanca(erroPrisma('P2002', { constraint: 'pessoa_cpf_cnpj_uk' })),
    );
    app.get('/inesperado', { config: { entidade: 'cliente', falha } }, lanca(new Error('conexão caiu')));
    app.get('/sem-config', lanca(new Error('conexão caiu')));
    app.get('/status-fastify', { config: { falha } }, lanca(Object.assign(new Error('Corpo grande'), { statusCode: 413 })));
    await app.ready();
  });
  after(() => app.close());

  const pede = async (url: string) => {
    const r = await app.inject({ url });
    return { status: r.statusCode, corpo: r.json() };
  };

  it('ErroNegocio: status e { erro, mensagem }', async () => {
    assert.deepEqual(await pede('/negocio'), { status: 400, corpo: { erro: 'invalido', mensagem: 'Escolha o cliente.' } });
    assert.deepEqual(await pede('/negocio-404'), { status: 404, corpo: { erro: 'nao_encontrado', mensagem: 'Não achei.' } });
  });

  it('rota com entidade: erro do banco traduzido; duplicado com mensagem própria', async () => {
    assert.deepEqual(await pede('/banco'), { status: 409, corpo: { erro: 'duplicado', mensagem: 'Já existe cliente com esse nome.' } });
    assert.deepEqual(await pede('/cpf'), { status: 409, corpo: { erro: 'duplicado', mensagem: 'Já existe um cliente com este CPF/CNPJ.' } });
  });

  it('falha inesperada: 500 com a mensagem da rota, sem vazar o erro interno', async () => {
    assert.deepEqual(await pede('/inesperado'), { status: 500, corpo: { erro: 'interno', mensagem: falha } });
  });

  it('sem config: 500 com mensagem genérica, SEM o detalhe interno; erro 4xx do Fastify mantém o status', async () => {
    assert.deepEqual(await pede('/sem-config'), { status: 500, corpo: { erro: 'interno', mensagem: 'Não foi possível concluir. Tente novamente.' } });
    assert.equal((await pede('/status-fastify')).status, 413);
  });
});
