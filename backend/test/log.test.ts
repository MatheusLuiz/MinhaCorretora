/** Log sem CPF/CNPJ inteiro (as URLs de consulta de documento e de busca vão para o log em produção). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mascararDocumentos } from '../src/util/formatos';

describe('mascararDocumentos', () => {
  it('CPF e CNPJ, com ou sem pontuação, viram 529***25', () => {
    assert.equal(mascararDocumentos('/api/documentos/cpf/52998224725'), '/api/documentos/cpf/529***25');
    assert.equal(mascararDocumentos('/api/documentos/cnpj/11.222.333%2F0001-81'), '/api/documentos/cnpj/112***81');
    assert.equal(mascararDocumentos('/api/clientes?busca=529.982.247-25&pagina=2'), '/api/clientes?busca=529***25&pagina=2');
  });

  it('ids, datas e texto ficam como estão', () => {
    for (const u of ['/api/clientes/123/ficha', '/api/relatorios/comissao?de=2026-11-01&ate=2026-11-30', '/api/importacao/2026-11', '/api/clientes?busca=ana'])
      assert.equal(mascararDocumentos(u), u);
  });
});
