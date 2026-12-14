/**
 * Comissão: leitura do extrato da seguradora (o que vira linha de comissão recebida) e o de-para de ramo.
 * Os extratos reais têm dados de clientes e não ficam no repositório: aqui as planilhas são montadas no teste.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { leitorDe, temLeitor } from '../src/services/importacao-comissao';
import { ramoDoQuiver } from '../src/services/importacao-producao';
import { gerarXlsx } from '../src/util/xlsx';

const COLUNAS_SANCOR = [
  'Data de Pagamento',
  'Criado em',
  'Segurado',
  'CPF/CNPJ Segurado',
  'Apólice',
  'Endosso',
  'Parcela',
  'Sub-Ramo',
  'Ramo',
  'Tipo de Pagamento',
  'Prêmio Tarifário (R$)',
  'Comissão (%)',
  'Valor Bruto (R$)',
  'Valor Líquido (R$)',
];

const extratoSancor = (linhas: (string | number)[][]) =>
  gerarXlsx(
    'Commissions',
    COLUNAS_SANCOR.map((titulo) => ({ titulo })),
    linhas,
  );

describe('seguradoras com leitor de extrato', () => {
  it('reconhece pelo nome, sem depender de acento e maiúsculas', () => {
    assert.equal(temLeitor('Sancor'), true);
    assert.equal(temLeitor('  tokio   marine '), true);
    assert.equal(temLeitor('Porto Seguro'), true);
    assert.equal(temLeitor('Seguradora Sem Leitor'), false);
  });
});

describe('extrato da Sancor', () => {
  const ler = leitorDe('Sancor')!;

  it('uma linha por pagamento, com data, valores, documento e ramo do cadastro', () => {
    const linhas = ler(
      extratoSancor([
        ['05/11/2026', '01/11/2026', 'Ana Souza', '123.456.789-01', '998877', '0', '1', 'Automóvel', 'Auto', 'Comissão', 1000, 20, 200, 180],
        ['', '', '', '', '', '', '', '', '', '', '', '', 200, 180], // linha de totais: ignorada
      ]),
      'sancor.xlsx',
    );
    assert.equal(linhas.length, 1);
    const l = linhas[0]!;
    assert.equal(new Date(l.data_recebimento).toISOString().slice(0, 10), '2026-11-05');
    assert.equal(l.data_recibo && new Date(l.data_recibo).toISOString().slice(0, 10), '2026-11-01');
    assert.equal(l.cliente, 'Ana Souza');
    assert.equal(l.cliente_documento, '12345678901');
    assert.equal(l.apolice, '998877');
    assert.equal(l.premio, 1000);
    assert.equal(l.percentual, 20);
    assert.equal(l.valor, 200);
    assert.equal(l.valor_liquido, 180);
    assert.equal(l.ramoCadastro, 'Auto');
  });

  it('documento que não é CPF nem CNPJ fica vazio; sub-ramo sem de-para fica sem ramo', () => {
    const [l] = ler(extratoSancor([['05/11/2026', '', 'X', '123', '1', '', '', 'Outro produto', '', '', 0, 0, 1, 1]]), 's.xlsx');
    assert.equal(l!.cliente_documento, null);
    assert.equal(l!.ramoCadastro, null);
  });

  it('arquivo que não é da Sancor: erro com o nome do arquivo', () => {
    const outro = gerarXlsx('A', [{ titulo: 'Qualquer' }], [['x']]);
    assert.throws(() => ler(outro, 'errado.xlsx'), /errado\.xlsx: não é o extrato de comissões da Sancor/);
  });

  it('linha sem valor bruto: erro (não grava comissão pela metade)', () => {
    assert.throws(
      () => ler(extratoSancor([['05/11/2026', '', 'X', '', '1', '', '', '', '', '', '', '', '', '']]), 's.xlsx'),
      /sem data de pagamento ou valor bruto/,
    );
  });
});

describe('ramo do Quiver → ramo do cadastro', () => {
  it('usa o de-para da produção', () => {
    assert.equal(ramoDoQuiver('AUTOMÓVEL - CASCO'), 'Auto');
    assert.equal(ramoDoQuiver('Automovel - Frota'), 'Frota');
  });

  it('produto manda: imobiliária e cartão', () => {
    assert.equal(ramoDoQuiver('QUALQUER', 'IMOBILIÁRIA'), ramoDoQuiver('', 'Imobiliaria'));
    assert.notEqual(ramoDoQuiver('QUALQUER', 'IMOBILIÁRIA'), null);
    assert.notEqual(ramoDoQuiver('QUALQUER', 'CARTÃO PROTEGIDO'), null);
  });

  it('ramo sem de-para: o nome em título; vazio: null', () => {
    assert.equal(ramoDoQuiver('RAMO INVENTADO DE TESTE'), 'Ramo Inventado de Teste');
    assert.equal(ramoDoQuiver(''), null);
    assert.equal(ramoDoQuiver(undefined), null);
  });
});
