'use client';

/** Janela do cliente, etapa Identificação: CPF/CNPJ (consulta), nome, nascimento, grupo de origem, Especial e ocorrências. */
import { OcorrenciasCliente } from '@/components/clientes/OcorrenciasCliente';
import { ESTADOS_CIVIS } from './cliente-dados';
import type { ContextoModalCliente } from './use-cliente-modal';

export function PainelIdentificacao({ c }: { c: ContextoModalCliente }): React.JSX.Element {
  const {
    id,
    opcoes,
    dados,
    doc,
    revalidando,
    marcacoes,
    setMarcacoes,
    apolicesCli,
    passo,
    achadoId,
    tipo,
    cotando,
    alvoId,
    editando,
    nomeTravado,
    fichaCli,
    definir,
    aoDigitarDocumento,
    revalidarCnpj,
    cadastrarOutro,
    status,
    rotulo,
  } = c;
  return (
    <section className="cliente__painel" role="tabpanel" id={`${id}-p0`} aria-labelledby={`${id}-t0`} hidden={passo !== 0}>
      <div className="cliente__secao">
        <h3 className="cliente__secao-titulo">
          Documento e nome
          {tipo && <span className="cliente__selo">{tipo === 'PF' ? 'Pessoa física' : 'Pessoa jurídica'}</span>}
        </h3>
        <div className="cliente__grade cliente__grade--doc">
          <div className="cad-campo">
            {rotulo('documento', 'CPF ou CNPJ', true)}
            <input
              id={`${id}-documento`}
              value={dados.documento}
              onChange={(e) => aoDigitarDocumento(e.target.value)}
              readOnly={editando}
              required
              autoFocus={!editando}
              autoComplete="off"
              inputMode="text"
              maxLength={18}
              placeholder="000.000.000-00"
            />
            {status(doc)}
            {cotando && achadoId !== null && (
              <button type="button" className="cliente__revalidar" onClick={cadastrarOutro}>
                outro cliente
              </button>
            )}
          </div>
          <div className="cad-campo cliente__span2">
            {nomeTravado ? (
              <label htmlFor={`${id}-nome`}>
                Razão social
                <span className="cad-campo__obrigatorio" aria-hidden="true">
                  {' '}
                  *
                </span>
                <span className="cad-campo__auto"> · validada na Receita</span>
                <button type="button" className="cliente__revalidar" onClick={() => void revalidarCnpj()} disabled={revalidando}>
                  {revalidando ? 'consultando…' : 'consultar de novo'}
                </button>
              </label>
            ) : (
              rotulo('nome', tipo === 'PJ' ? 'Razão social' : 'Nome completo', true)
            )}
            <input
              id={`${id}-nome`}
              value={dados.nome}
              onChange={(e) => definir('nome', e.target.value)}
              readOnly={nomeTravado}
              title={nomeTravado ? 'Razão social validada na Receita: só muda consultando o CNPJ de novo.' : undefined}
              required
              maxLength={200}
              autoComplete="off"
            />
          </div>
        </div>
      </div>

      {!tipo && (
        <p className="cliente__dica">
          Digite o CPF ou o CNPJ completo: os campos de pessoa física ou de empresa aparecem aqui, e o CNPJ já preenche os dados da Receita.
        </p>
      )}

      {tipo && (
        <div className="cliente__secao">
          <h3 className="cliente__secao-titulo">{tipo === 'PF' ? 'Dados pessoais' : 'Dados da empresa'}</h3>
          <div className="cliente__grade cliente__grade--pessoais">
            {tipo === 'PF' && (
              <>
                <div className="cad-campo">
                  {rotulo('nascimento', 'Data de nascimento')}
                  <input
                    id={`${id}-nascimento`}
                    type="date"
                    value={dados.dataNascimento}
                    max={new Date().toISOString().slice(0, 10)}
                    min="1900-01-01"
                    onChange={(e) => definir('dataNascimento', e.target.value)}
                  />
                </div>
                <div className="cad-campo">
                  {rotulo('sexo', 'Sexo')}
                  <select id={`${id}-sexo`} value={dados.sexo} onChange={(e) => definir('sexo', e.target.value)}>
                    <option value="">— não informado —</option>
                    <option value="F">Feminino</option>
                    <option value="M">Masculino</option>
                  </select>
                </div>
                <div className="cad-campo">
                  {rotulo('civil', 'Estado civil')}
                  <select id={`${id}-civil`} value={dados.estadoCivil} onChange={(e) => definir('estadoCivil', e.target.value)}>
                    <option value="">— não informado —</option>
                    {ESTADOS_CIVIS.map(([v, r]) => (
                      <option key={v} value={v}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="cad-campo">
                  {rotulo('rg', 'RG')}
                  <input id={`${id}-rg`} value={dados.rg} onChange={(e) => definir('rg', e.target.value)} maxLength={20} autoComplete="off" />
                </div>
                <div className="cad-campo cliente__span2">
                  {rotulo('profissao', 'Profissão')}
                  <input id={`${id}-profissao`} value={dados.profissao} onChange={(e) => definir('profissao', e.target.value)} maxLength={100} />
                </div>
              </>
            )}

            {tipo === 'PJ' && (
              <>
                <div className="cad-campo">
                  {rotulo('fantasia', 'Nome fantasia')}
                  <input id={`${id}-fantasia`} value={dados.nomeFantasia} onChange={(e) => definir('nomeFantasia', e.target.value)} maxLength={200} />
                </div>
                <div className="cad-campo">
                  {rotulo('ie', 'Inscrição estadual')}
                  <input
                    id={`${id}-ie`}
                    value={dados.inscricaoEstadual}
                    onChange={(e) => definir('inscricaoEstadual', e.target.value)}
                    maxLength={20}
                    placeholder="Número ou ISENTO"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="cliente__secao">
        <h3 className="cliente__secao-titulo">Classificação</h3>
        {/* Grupo de ORIGEM e, ao lado, a observação (usuário, 09/11/2026: ocupar menos espaço). A antiga
      "Origem" (com loja / PA) saiu em 11/11/2026: loja e PA da Credi ficam na produção (canal). */}
        <div className="cliente__classif">
          <div className="cliente__classif-campos">
            <div className="cad-campo">
              {rotulo('grupo', 'Grupo de origem')}
              <select id={`${id}-grupo`} value={dados.grupoClienteId} onChange={(e) => definir('grupoClienteId', e.target.value)}>
                {opcoes?.gruposCliente.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nome}
                    {g.padrao ? ' (padrão)' : ''}
                  </option>
                ))}
              </select>
            </div>
            {/* Especial (usuário, 11/11/2026): marcado uma vez, fica para sempre (não desmarca), com o
        motivo — que vai para o histórico do cliente (aba Atendimento). */}
            {marcacoes?.especial ? (
              <div className="cliente__especial">
                <label className="cad-checkbox" title="Cliente Especial não pode ser desmarcado">
                  <input type="checkbox" checked disabled />
                  Cliente especial
                </label>
                <small className="texto-discreto">
                  {marcacoes.especialEm ? `Desde ${new Date(marcacoes.especialEm).toLocaleDateString('pt-BR')}` : 'Marcado'}
                  {marcacoes.especialPor ? ` · ${marcacoes.especialPor}` : ''}: {marcacoes.especialMotivo}
                </small>
              </div>
            ) : (
              <div className="cliente__especial">
                <label className="cad-checkbox" title="Depois de salvo, não pode ser desmarcado">
                  <input type="checkbox" checked={dados.especial} onChange={(e) => definir('especial', e.target.checked)} />
                  Cliente especial
                </label>
                {dados.especial && (
                  <div className="cad-campo">
                    {rotulo('especial-motivo', 'Motivo', true)}
                    <textarea
                      id={`${id}-especial-motivo`}
                      rows={2}
                      maxLength={1000}
                      value={dados.especialMotivo}
                      onChange={(e) => definir('especialMotivo', e.target.value)}
                      placeholder="Por que este cliente é especial (fica no histórico; depois de salvo não pode ser desmarcado)"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="cad-campo cliente__classif-obs">
            {rotulo('observacao', 'Observação')}
            <textarea
              id={`${id}-observacao`}
              rows={3}
              maxLength={2000}
              value={dados.observacao}
              onChange={(e) => definir('observacao', e.target.value)}
              placeholder="Anotações internas sobre o cliente (não aparece para ele)"
            />
            <small className="cad-campo__ajuda cliente__contador">{dados.observacao.length}/2000</small>
          </div>
        </div>
      </div>
      {/* Ocorrências (cliente Especial): só de cliente já cadastrado (usuário, 10/11/2026). */}
      {marcacoes && alvoId !== null && !fichaCli && <OcorrenciasCliente clienteId={alvoId} m={marcacoes} apolices={apolicesCli} aoMudar={setMarcacoes} />}
    </section>
  );
}
