'use client';

/** Janela do cliente, etapa Endereço: CEP (consulta automática), logradouro, bairro, cidade/UF. */
import type { Endereco } from './cliente-dados';
import type { ContextoModalCliente } from './use-cliente-modal';

export function PainelEndereco({ c, en }: { c: ContextoModalCliente; en: Endereco }): React.JSX.Element {
  const { id, opcoes, cep, cepTravou, municipios, passo, enderecoResumo, definirEndereco, aoDigitarCep, editarRua, status, rotulo } = c;
  return (
    <section className="cliente__painel" role="tabpanel" id={`${id}-p2`} aria-labelledby={`${id}-t2`} hidden={passo !== 2}>
      <div className="cliente__secao cliente__cep">
        <div className="cad-campo">
          {rotulo('cep', 'CEP', true)}
          <input
            id={`${id}-cep`}
            value={en.cep}
            onChange={(e) => aoDigitarCep(e.target.value)}
            inputMode="numeric"
            maxLength={9}
            placeholder="00000-000"
            autoComplete="off"
          />
        </div>
        <div className="cliente__status-cep">
          {status(cep) ?? (
            <small className="cad-campo__ajuda">
              Com o CEP, rua, bairro e cidade são preenchidos e validados sozinhos.{' '}
              <a href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noreferrer">
                Não sei o CEP
              </a>
            </small>
          )}
          {enderecoResumo && (
            <div className="cliente__resumo" aria-live="polite">
              <span className="cliente__resumo-rotulo">Como vai ficar</span>
              {enderecoResumo}
            </div>
          )}
        </div>
      </div>

      <div className="cliente__secao">
        <h3 className="cliente__secao-titulo">Endereço{cepTravou && <span className="cad-campo__auto"> · cidade e estado vieram do CEP</span>}</h3>
        <div className="cliente__grade cliente__grade--12">
          <div className="cad-campo cliente__c4">
            {rotulo('estado', 'Estado', true)}
            <select
              id={`${id}-estado`}
              value={en.estadoId}
              onChange={(e) => definirEndereco({ estadoId: e.target.value, municipioId: '', logradouroId: null })}
              disabled={cepTravou}
            >
              <option value="">Selecione…</option>
              {opcoes?.estados.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.sigla} — {e.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="cad-campo cliente__c8">
            {rotulo('municipio', 'Município', true)}
            <select
              id={`${id}-municipio`}
              value={en.municipioId}
              onChange={(e) => definirEndereco({ municipioId: e.target.value, logradouroId: null })}
              disabled={cepTravou || !en.estadoId}
            >
              <option value="">{en.estadoId ? 'Selecione…' : '— escolha o estado —'}</option>
              {municipios.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="cad-campo cliente__c2">
            {rotulo('tipo-log', 'Tipo')}
            <select id={`${id}-tipo-log`} value={en.tipo} onChange={(e) => editarRua({ tipo: e.target.value })}>
              {(opcoes?.tiposLogradouro ?? ['Rua']).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="cad-campo cliente__c6">
            {rotulo('logradouro', 'Logradouro', true)}
            <input
              id={`${id}-logradouro`}
              value={en.logradouro}
              onChange={(e) => editarRua({ logradouro: e.target.value })}
              maxLength={150}
              autoComplete="off"
            />
          </div>
          {/* Número e complemento: fora da tela (cotação não precisa); seguem no banco. */}
          <div className="cad-campo cliente__c4">
            {rotulo('bairro', 'Bairro', true)}
            <input id={`${id}-bairro`} value={en.bairro} onChange={(e) => editarRua({ bairro: e.target.value })} maxLength={100} />
          </div>
        </div>
      </div>
    </section>
  );
}
