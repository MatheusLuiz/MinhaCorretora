/** Cotação: ranking das seguradoras e as regras dos valores e dos produtores (sem banco). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErroCotacao, melhoresSeguradoras, validarItens, validarProdutores } from '../src/services/cotacoes';

const nomes = new Map([
  [1, 'Allianz'],
  [2, 'Porto Seguro'],
  [3, 'Tokio Marine'],
]);

/** O erro com a mensagem que a tela mostra. */
const recusa = (fn: () => unknown, mensagem: RegExp) =>
  assert.throws(fn, (e: unknown) => e instanceof ErroCotacao && e.status === 400 && mensagem.test(e.message));

describe('ranking (3 melhores)', () => {
  it('só as Cotada com prêmio, do menor para o maior; empate pelo nome; no máximo 3', () => {
    const s = (seguradoraId: number, nome: string, premio: number | null, status = 'Cotada') => ({ seguradoraId, nome, premio, status });
    assert.deepEqual(
      melhoresSeguradoras([s(1, 'C', 900), s(2, 'B', 500), s(3, 'A', 500), s(4, 'D', 100, 'Recusada'), s(5, 'E', null), s(6, 'F', 950), s(7, 'G', 1000)]),
      [3, 2, 1],
    );
    assert.deepEqual(melhoresSeguradoras([]), []);
  });
});

describe('valores das seguradoras', () => {
  it('prêmio sem situação vira Cotada; arredonda em centavos; campos vazios ficam null', () => {
    const [i] = validarItens([{ seguradoraId: 1, premio: '1234.567', comissao: '', parcelas: '10' }], nomes);
    assert.equal(i!.status, 'Cotada');
    assert.equal(i!.premio, 1234.57);
    assert.equal(i!.comissao_percentual, null);
    assert.equal(i!.parcelas, 10);
    assert.equal(i!.observacao, null);
  });

  it('sem prêmio e sem situação: Pendente; Recusada pode ficar sem valor', () => {
    const [a, b] = validarItens([{ seguradoraId: 1 }, { seguradoraId: 2, status: 'Recusada' }], nomes);
    assert.equal(a!.status, 'Pendente');
    assert.equal(b!.status, 'Recusada');
    assert.equal(b!.premio, null);
  });

  it('recusa o que a tela não pode gravar', () => {
    recusa(() => validarItens([{ seguradoraId: 'x' }], nomes), /Seguradora inválida/);
    recusa(() => validarItens([{ seguradoraId: 1 }, { seguradoraId: 1 }], nomes), /repetida/);
    recusa(() => validarItens([{ seguradoraId: 1, premio: -1 }], nomes), /Prêmio inválido/);
    recusa(() => validarItens([{ seguradoraId: 1, status: 'Cotada' }], nomes), /Informe o prêmio/);
    recusa(() => validarItens([{ seguradoraId: 1, premio: 100, premioLiquido: 101 }], nomes), /líquido não pode ser maior/);
    recusa(() => validarItens([{ seguradoraId: 2, premio: 100, comissao: 101 }], nomes), /Porto Seguro: comissão % inválido/);
    recusa(() => validarItens([{ seguradoraId: 3, premio: 100, comissao: 10, cocorretor: 11 }], nomes), /Tokio Marine: a % do co-corretor não pode passar/);
    recusa(() => validarItens([{ seguradoraId: 1, premio: 100, parcelas: 49 }], nomes), /de 1 \(à vista\) a 48/);
    recusa(() => validarItens([{ seguradoraId: 1, premio: 100, parcelas: 1.5 }], nomes), /de 1 \(à vista\) a 48/);
    recusa(() => validarItens([{ seguradoraId: 1, premio: 100, formaRecebimentoId: 'abc' }], nomes), /forma de recebimento inválida/);
  });
});

describe('produtores da cotação', () => {
  it('funcionário (f) e produtor de loja (l), somando 100%', () => {
    assert.deepEqual(
      validarProdutores([
        { chave: 'f10', percentual: 60 },
        { chave: 'l7', percentual: '40' },
      ]),
      [
        { funcionario_id: 10, produtor_loja_id: null, percentual: 60 },
        { funcionario_id: null, produtor_loja_id: 7, percentual: 40 },
      ],
    );
    assert.deepEqual(validarProdutores([]), []);
  });

  it('soma com centavos de % (33,33 + 33,33 + 33,34) fecha 100', () => {
    assert.equal(
      validarProdutores([
        { chave: 'f1', percentual: 33.33 },
        { chave: 'f2', percentual: 33.33 },
        { chave: 'f3', percentual: 33.34 },
      ]).length,
      3,
    );
  });

  it('recusa produtor sem chave, repetido, sem % ou soma diferente de 100', () => {
    recusa(() => validarProdutores([{ chave: 'x1', percentual: 100 }]), /Escolha o produtor/);
    recusa(
      () =>
        validarProdutores([
          { chave: 'f1', percentual: 50 },
          { chave: 'f1', percentual: 50 },
        ]),
      /repetido/,
    );
    recusa(() => validarProdutores([{ chave: 'f1', percentual: 0 }]), /maior que zero/);
    recusa(
      () =>
        validarProdutores([
          { chave: 'f1', percentual: 60 },
          { chave: 'f2', percentual: 30 },
        ]),
      /tem que dar 100% \(está 90%\)/,
    );
    recusa(() => validarProdutores([{ chave: 'f1', percentual: 50.5 }]), /está 50,5%/);
  });
});
