/** Leitura dos relatórios (CSV do Quiver/Teleport, XLSX das seguradoras): base de toda importação. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chave, comCabecalho, dataBr, dataExcel, lerCsv, lerXlsx, numeroBr } from '../src/util/planilhas';
import { ErroNegocio } from '../src/util/erros';
import { gerarXlsx } from '../src/util/xlsx';

describe('lerCsv', () => {
  it('separa por ; e respeita aspas, aspas duplas e \\r\\n', () => {
    const csv = Buffer.from('a;"b;c";"d""e"\r\n1;2;3\n', 'latin1');
    assert.deepEqual(lerCsv(csv), [
      ['a', 'b;c', 'd"e'],
      ['1', '2', '3'],
    ]);
  });

  it('lê latin1 por padrão (acentos do Quiver)', () => {
    assert.deepEqual(lerCsv(Buffer.from('Início;Ação\n', 'latin1')), [['Início', 'Ação']]);
  });

  it('quebra de linha dentro de aspas fica no campo', () => {
    assert.deepEqual(lerCsv(Buffer.from('x;"linha 1\nlinha 2"\n', 'latin1')), [['x', 'linha 1\nlinha 2']]);
  });
});

describe('comCabecalho', () => {
  it('acha o cabeçalho depois das linhas de título e monta os objetos', () => {
    const linhas = [['Relatório de produção'], [''], ['Documento', 'Cliente'], ['123', ' Ana '], ['', '']];
    assert.deepEqual(comCabecalho(linhas, 'Documento'), [{ Documento: '123', Cliente: 'Ana' }]);
  });

  it('junta a linha que o Quiver quebrou em duas (Observações com quebra sem aspas)', () => {
    const linhas = [
      ['Doc', 'Obs', 'Valor'],
      ['1', 'começo'],
      ['fim', '10'],
    ];
    assert.deepEqual(comCabecalho(linhas, 'Doc'), [{ Doc: '1', Obs: 'começo\nfim', Valor: '10' }]);
  });

  it('linha curta de propósito (não fecha no tamanho do cabeçalho) fica como está', () => {
    const linhas = [
      ['Doc', 'Obs', 'Valor'],
      ['1', 'a'],
    ];
    assert.deepEqual(comCabecalho(linhas, 'Doc'), [{ Doc: '1', Obs: 'a', Valor: '' }]);
  });

  it('arquivo sem o cabeçalho é aviso para a tela (ErroNegocio 400), não falha do sistema', () => {
    assert.throws(
      () => comCabecalho([['outra', 'coisa']], 'Prev Pagto'),
      (e: unknown) => e instanceof ErroNegocio && e.status === 400 && /Prev Pagto/.test(e.message),
    );
  });
});

describe('datas e números', () => {
  it('dataBr: dd/mm/aaaa (com ou sem hora) → AAAA-MM-DD', () => {
    assert.equal(dataBr('05/11/2026'), '2026-11-05');
    assert.equal(dataBr('05/11/2026 13:45:00'), '2026-11-05');
    assert.equal(dataBr('2026-11-05'), null);
    assert.equal(dataBr(undefined), null);
  });

  it('dataExcel: número serial → data', () => {
    assert.equal(dataExcel('46331'), '2026-11-05');
    assert.equal(dataExcel(''), null);
    assert.equal(dataExcel('0'), null);
    assert.equal(dataExcel('abc'), null);
  });

  it('numeroBr: 1.234,56 → 1234.56; negativo; R$; vazio', () => {
    assert.equal(numeroBr('1.234,56'), 1234.56);
    assert.equal(numeroBr('-43,32'), -43.32);
    assert.equal(numeroBr('R$ 10,00'), 10);
    assert.equal(numeroBr(''), null);
    assert.equal(numeroBr(undefined), null);
  });

  it('chave: maiúsculas, sem acento, espaços normalizados', () => {
    assert.equal(chave('  Tokio   Marine '), 'TOKIO MARINE');
    assert.equal(chave('Automóvel - Casco'), 'AUTOMOVEL - CASCO');
    assert.equal(chave('Cartão'), 'CARTAO');
    assert.equal(chave(undefined), '');
  });
});

describe('lerXlsx', () => {
  it('lê a planilha gerada pelo próprio sistema (texto e número)', () => {
    const xlsx = gerarXlsx(
      'Aba',
      [{ titulo: 'Nome' }, { titulo: 'Valor' }],
      [
        ['Ana & Cia <ltda>', 10.5],
        ['José', 2],
      ],
    );
    assert.deepEqual(lerXlsx(xlsx), [
      ['Nome', 'Valor'],
      ['Ana & Cia <ltda>', '10.5'],
      ['José', '2'],
    ]);
  });
});
