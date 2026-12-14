/** Formatação que as telas mostram (moeda, %, datas, meses, ciclo) e o tratamento de texto digitado. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatarData,
  formatarDataHora,
  formatarDocumento,
  formatarInteiro,
  formatarMoeda,
  formatarMoedaCentavos,
  formatarPercentual,
  formatarTelefone,
  hojeIso,
  mesAno,
  mesAnoCurto,
  nomeCiclo,
  porcento,
} from '../../src/lib/formatos';
import { iniciais, mascaraCep, normalizar, soDigitos } from '../../src/lib/texto';

// O Intl usa espaço não separável entre "R$" e o número.
const semNbsp = (s: string) => s.replace(/ /g, ' ');

describe('moeda e números', () => {
  it('moeda sem centavos (dashboards) e com centavos (cotação)', () => {
    assert.equal(semNbsp(formatarMoeda(1234.56)), 'R$ 1.235');
    assert.equal(semNbsp(formatarMoedaCentavos(1234.5)), 'R$ 1.234,50');
    assert.equal(semNbsp(formatarMoedaCentavos(-43.32)), '-R$ 43,32');
    assert.equal(formatarInteiro(1234567), '1.234.567');
  });

  it('percentual com uma casa e vírgula; total vazio → "—"', () => {
    assert.equal(porcento(12.345), '12,3%');
    assert.equal(formatarPercentual(3, 8), '37,5%');
    assert.equal(formatarPercentual(1, 0), '—');
    assert.equal(formatarPercentual(1, undefined), '—');
  });
});

describe('datas, meses e ciclo', () => {
  it('data ISO → dd/mm/aaaa (com ou sem hora); vazio → ""', () => {
    assert.equal(formatarData('2026-11-05'), '05/11/2026');
    assert.equal(formatarData('2026-11-05T13:00:00Z'), '05/11/2026');
    assert.equal(formatarData(null), '');
  });

  it('mês por extenso, abreviado e o ciclo de produção (dez–nov)', () => {
    assert.equal(mesAno('2026-12'), 'Dezembro/2026');
    assert.equal(mesAno('2026-03'), 'Março/2026');
    assert.equal(mesAnoCurto('2026-10'), 'out/2026');
    assert.equal(nomeCiclo(2026), 'Dez/2025 – Nov/2026');
  });

  it('data e hora no formato da tela; hoje no formato do campo de data', () => {
    assert.match(formatarDataHora('2026-12-01T17:30:00Z'), /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    assert.match(hojeIso(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('documentos e telefones', () => {
  it('CPF, CNPJ e telefone com máscara; o resto como veio', () => {
    assert.equal(formatarDocumento('52998224725'), '529.982.247-25');
    assert.equal(formatarDocumento('11222333000181'), '11.222.333/0001-81');
    assert.equal(formatarDocumento('123'), '123');
    assert.equal(formatarTelefone('41999998888'), '(41) 99999-8888');
    assert.equal(formatarTelefone('4133334444'), '(41) 3333-4444');
    assert.equal(formatarTelefone(null), '');
  });
});

describe('texto digitado', () => {
  it('só dígitos, máscara de CEP, busca sem acento e iniciais', () => {
    assert.equal(soDigitos('529.982.247-25'), '52998224725');
    assert.equal(soDigitos(null), '');
    assert.equal(mascaraCep('80010000'), '80010-000');
    assert.equal(mascaraCep('800100009999'), '80010-000');
    assert.equal(mascaraCep('8001'), '8001');
    assert.equal(normalizar('São José AÇÃO'), 'sao jose acao');
    assert.equal(iniciais('ana maria souza'), 'AM');
    assert.equal(iniciais('  Pedro  '), 'P');
  });
});
