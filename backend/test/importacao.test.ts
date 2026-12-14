/**
 * Importação: o que é recusado ANTES de tocar no banco (a tela mostra a mensagem). A leitura dos relatórios
 * está em planilhas.test.ts e a dos extratos de comissão em comissao.test.ts.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enviarExtratosComissao, iniciarImportacao } from '../src/services/importacao';
import { ErroNegocio } from '../src/util/erros';

const semLog = { error() {} };
const b64 = (s: string) => Buffer.from(s).toString('base64');

/** Recusa com 400 e a mensagem. */
const recusa = (p: Promise<unknown>, mensagem: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof ErroNegocio && e.status === 400 && mensagem.test(e.message));

describe('importação da produção: conferências da entrada', () => {
  it('exige o modelo', () => recusa(iniciarImportacao({}, 'u', semLog), /Escolha o sistema e o modelo/));
  it('modelo tem de ser id válido', () => recusa(iniciarImportacao({ modeloId: 'abc', mes: '2026-01' }, 'u', semLog), /Escolha o sistema e o modelo/));
  it("mês no formato AAAA-MM (ou 'todos')", async () => {
    await recusa(iniciarImportacao({ modeloId: 1 }, 'u', semLog), /Informe o mês/);
    await recusa(iniciarImportacao({ modeloId: 1, mes: '2026-13' }, 'u', semLog), /Informe o mês/);
    await recusa(iniciarImportacao({ modeloId: 1, mes: '01/2026' }, 'u', semLog), /Informe o mês/);
  });
  it('arquivos: pelo menos 1, no máximo 10, cada um com nome e conteúdo', async () => {
    await recusa(iniciarImportacao({ modeloId: 1, mes: '2026-01', arquivos: [] }, 'u', semLog), /pelo menos um arquivo/);
    const onze = Array.from({ length: 11 }, () => ({ nome: 'a.csv', conteudo: b64('x') }));
    await recusa(iniciarImportacao({ modeloId: 1, mes: 'todos', arquivos: onze }, 'u', semLog), /No máximo 10/);
    await recusa(iniciarImportacao({ modeloId: 1, mes: 'todos', arquivos: [{ nome: 1 }] }, 'u', semLog), /Arquivo inválido/);
  });
});

describe('extratos de comissão: conferências da entrada', () => {
  it('exige seguradora e modelo de comissão', () => recusa(enviarExtratosComissao({}, 'u'), /Escolha a seguradora e o modelo/));
});
