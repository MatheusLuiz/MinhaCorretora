'use client';

import { FORMATOS_LIVRES, NOME_SISTEMA, nomeFormato, nomeMes } from './comum';
import type { ContextoPainelImportacao } from './use-painel-importacao';

/** Topo da tela: 1º o sistema, 2º o modelo, 3º o arquivo (usuário, 16/11/2026); a conferência abre numa janela (01/12/2026). */
export function BarraEnvio({ p }: { p: ContextoPainelImportacao }): React.JSX.Element {
  const {
    sistema,
    sistemas,
    seguradoras,
    escolherSistema,
    modeloId,
    escolherModelo,
    modelosDoSistema,
    modeloEscolhido,
    ehComissao,
    podeImportar,
    entrada,
    escolher,
    escolherComissao,
    rodando,
    analisando,
    enviando,
    andamento,
    janela,
    setJanela,
  } = p;
  // Formato do arquivo do modelo escolhido (usuário, 03/12/2026): a tela diz qual é e só deixa escolher esse tipo.
  const formato = modeloEscolhido?.formato ?? null;
  const aceitos = formato ?? (ehComissao ? FORMATOS_LIVRES : ['.csv']);
  return (
    <section className="importacao__envio" aria-label="Arquivos do mês">
      <div className="cad-barra">
        <label className="ver-por">
          Sistema
          <select value={sistema} onChange={(e) => escolherSistema(e.target.value)} disabled={rodando || analisando || enviando}>
            <option value="">Escolha…</option>
            {/* Sistema = Quiver, Teleport ou a seguradora (só o nome); o tipo fica no Modelo (24/11/2026). */}
            {sistemas.map((s) => (
              <option key={s} value={s}>
                {NOME_SISTEMA[s]}
              </option>
            ))}
            {seguradoras.map(([codigo, nome]) => (
              <option key={codigo} value={codigo}>
                {nome}
              </option>
            ))}
          </select>
        </label>
        <label className="ver-por">
          Modelo
          <select
            value={modeloId ?? ''}
            onChange={(e) => escolherModelo(e.target.value ? Number(e.target.value) : null)}
            disabled={!sistema || rodando || analisando}
          >
            <option value="">{sistema ? 'Escolha…' : 'Escolha o sistema'}</option>
            {modelosDoSistema.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
        </label>
        <input
          ref={entrada}
          type="file"
          accept={aceitos.join(',')}
          multiple={ehComissao || sistema === 'teleport'}
          hidden
          onChange={(e) => void (ehComissao ? escolherComissao(e.target.files) : escolher(e.target.files))}
        />
        <button
          type="button"
          className="botao botao--primario"
          onClick={() => entrada.current?.click()}
          disabled={!modeloId || analisando || rodando || enviando || !podeImportar}
          title={!modeloId ? 'Escolha o sistema e o modelo primeiro' : undefined}
        >
          {analisando
            ? 'Lendo arquivo…'
            : `${ehComissao || sistema === 'teleport' ? 'Escolher arquivos' : 'Escolher arquivo'}${formato ? ` (${nomeFormato(formato)})` : ''}`}
        </button>
        {rodando && janela !== 'andamento' && (
          <span className="alerta alerta--aviso importacao__rodando" role="status">
            Importando {andamento?.mes ? nomeMes(andamento.mes) : ''}… {andamento?.segundos ?? 0} s{andamento?.meu === false ? ' (outra pessoa)' : ''}
            <button type="button" className="botao botao--discreto" onClick={() => setJanela('andamento')}>
              Ver andamento
            </button>
          </span>
        )}
      </div>
      {modeloEscolhido && (
        <div className="importacao__formato">
          <p>
            <strong>Formato do arquivo:</strong>{' '}
            {formato ? (
              formato.map((e) => (
                <span key={e} className="etiqueta importacao__ext">
                  {e.slice(1).toUpperCase()}
                </span>
              ))
            ) : (
              <span className="texto-discreto">ainda não definido: envie o extrato como o portal entrega ({nomeFormato(FORMATOS_LIVRES)})</span>
            )}
          </p>
          {modeloEscolhido.descricao && <p className="texto-discreto importacao__instrucoes">{modeloEscolhido.descricao}</p>}
          {/* "Onde baixar" só na produção (Quiver/Teleport): o da comissão era genérico (usuário, 03/12/2026: "pode tirar") */}
          {!ehComissao && modeloEscolhido.instrucoes && <p className="texto-discreto importacao__instrucoes">Onde baixar: {modeloEscolhido.instrucoes}</p>}
        </div>
      )}
    </section>
  );
}
