'use client';

import { formatarInteiro } from '@/lib/formatos';
import { duracao, nomeMes, tamanho } from './comum';
import { ListaArquivos, NumerosResultado } from './partes';
import type { ContextoPainelImportacao } from './use-painel-importacao';

/** Prévia: o que foi lido de cada arquivo, o mês (produção) e Cancelar / Importar. */
export function EtapaPrevia({ p }: { p: ContextoPainelImportacao }): React.JSX.Element {
  const {
    erro,
    ehComissao,
    modeloEscolhido,
    analise,
    remover,
    aviso,
    mesesDisponiveis,
    problemas,
    quivers,
    mes,
    setMes,
    sistema,
    entrada,
    fecharJanela,
    arquivos,
    enviando,
    podeImportar,
    enviarComissao,
    importar,
    pronto,
  } = p;
  return (
    <>
      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      {ehComissao && !modeloEscolhido?.configurado && (
        <p className="alerta alerta--aviso">
          O modelo de comissão da {modeloEscolhido?.sistemaNome} ainda não está configurado: o arquivo fica guardado e a importação entra quando ele for
          configurado.
        </p>
      )}
      {analise.length > 0 && (
        <ul className="importacao__arquivos importacao__arquivos--janela">
          {analise.map((a) => (
            <li key={a.nome} className={`importacao__arquivo${a.erro || a.faltam.length ? ' importacao__arquivo--erro' : ''}`}>
              <div className="importacao__arquivo-info">
                <strong>{ehComissao ? a.nome : (a.modelo ?? 'Modelo não reconhecido')}</strong>
                <span className="texto-discreto">{ehComissao ? tamanho(a.tamanho) : `${a.nome} · ${tamanho(a.tamanho)}`}</span>
                {!ehComissao && (
                  <span className="texto-discreto">
                    {a.erro ??
                      (a.faltam.length
                        ? `Faltam as colunas: ${a.faltam.join(', ')}`
                        : `${formatarInteiro(a.linhas)} linhas · ${a.meses
                            .slice(0, 3)
                            .map((m) => `${nomeMes(m.mes)} (${formatarInteiro(m.linhas)})`)
                            .join(', ')}${a.meses.length > 3 ? ` e mais ${a.meses.length - 3}` : ''}`)}
                  </span>
                )}
              </div>
              <button type="button" className="botao botao--discreto" onClick={() => remover(a.nome)} aria-label={`Tirar ${a.nome}`} title="Tirar este arquivo">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {aviso && <p className={`alerta ${aviso.erro ? 'alerta--erro' : 'alerta--aviso'}`}>{aviso.texto}</p>}

      {!ehComissao && mesesDisponiveis.length > 0 && !problemas.length && quivers.length <= 1 && (
        <div className="cad-barra">
          <label className="ver-por">
            Mês
            <select value={mes} onChange={(e) => setMes(e.target.value)}>
              {/* Arquivo com vários meses (ex.: o ciclo inteiro): importa todos de uma vez (26/11/2026). */}
              {mesesDisponiveis.length > 1 && <option value="todos">Todos os meses do arquivo ({mesesDisponiveis.length})</option>}
              {mesesDisponiveis.map((m) => (
                <option key={m.mes} value={m.mes}>
                  {nomeMes(m.mes)}
                </option>
              ))}
            </select>
          </label>
          <span className="texto-discreto">Apólice já importada só é completada onde estiver vazio.</span>
        </div>
      )}

      <div className="cad-acoes-form importacao__acoes">
        {(ehComissao || sistema === 'teleport') && (
          <button type="button" className="botao botao--discreto importacao__mais" onClick={() => entrada.current?.click()}>
            + Arquivo
          </button>
        )}
        <button type="button" className="botao botao--discreto" onClick={fecharJanela}>
          Cancelar
        </button>
        {ehComissao ? (
          <button
            type="button"
            className="botao botao--primario"
            onClick={() => void enviarComissao()}
            disabled={!arquivos.length || enviando || !podeImportar}
          >
            Importar {arquivos.length > 1 ? `${arquivos.length} arquivos` : ''}
          </button>
        ) : (
          <button type="button" className="botao botao--primario" onClick={() => void importar()} disabled={!pronto || !podeImportar}>
            Importar
          </button>
        )}
      </div>
    </>
  );
}

/** Andamento: o envio de comissão (rápido, sem progresso) ou a importação de produção em segundo plano. */
export function EtapaAndamento({ p }: { p: ContextoPainelImportacao }): React.JSX.Element {
  const { enviando, arquivos, modeloEscolhido, andamento } = p;
  if (enviando)
    return (
      <div className="importacao__etapa" role="status" aria-live="polite">
        <strong>
          Importando {arquivos.length} {arquivos.length === 1 ? 'arquivo' : 'arquivos'} da {modeloEscolhido?.sistemaNome}…
        </strong>
        <div className="importacao__barra importacao__barra--indeterminada">
          <span />
        </div>
        <span className="texto-discreto">Aguarde, termina em instantes.</span>
      </div>
    );
  const progresso = andamento?.progresso;
  return (
    <>
      <ListaArquivos arquivos={andamento?.arquivos ?? []} />
      <div className="importacao__etapa" role="status" aria-live="polite">
        <div className="importacao__etapa-texto">
          <strong>{progresso?.etapa ?? 'Começando…'}</strong>
          {progresso?.total ? (
            <span className="texto-discreto">
              {formatarInteiro(progresso.feito ?? 0)} de {formatarInteiro(progresso.total)}
            </span>
          ) : null}
        </div>
        <div
          className={`importacao__barra${progresso?.total ? '' : ' importacao__barra--indeterminada'}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progresso?.total ?? undefined}
          aria-valuenow={progresso?.total ? (progresso.feito ?? 0) : undefined}
        >
          <span style={progresso?.total ? { width: `${Math.round(((progresso.feito ?? 0) / progresso.total) * 100)}%` } : undefined} />
        </div>
        <span className="texto-discreto">{duracao(andamento?.segundos ?? 0)} · pode fechar esta janela, a importação continua</span>
      </div>
    </>
  );
}

/** Fim: sucesso (fecha sozinha depois da contagem) ou erro (fica aberta para ler). */
export function EtapaFim({ p }: { p: ContextoPainelImportacao }): React.JSX.Element {
  const { erroFim, fimComissao, final, contagem, setContagem, fecharJanela } = p;
  const deProducao = !fimComissao ? final : null;
  return (
    <>
      {erroFim ? (
        <p className="alerta alerta--erro" role="alert">
          {erroFim}
        </p>
      ) : (
        <p className="alerta alerta--sucesso" role="status">
          {fimComissao ? fimComissao.texto : `Importação gravada com sucesso: ${formatarInteiro(final?.resultado?.gravado?.apolices ?? 0)} apólices novas.`}
        </p>
      )}
      {deProducao && <ListaArquivos arquivos={deProducao.arquivos} />}
      {deProducao?.resultado && (
        <NumerosResultado resultado={deProducao.resultado} enviouQuiver={deProducao.arquivos.some((a) => a.sistema === 'quiver' && !a.reaproveitado)} />
      )}
      {/* Não entraram por CPF/CNPJ inválido (08/12/2026): corrigir na origem; a próxima importação traz. */}
      {!!deProducao?.resultado?.docInvalido?.length && (
        <div className="alerta alerta--aviso" role="alert">
          <strong>Não entraram: CPF/CNPJ inválido. Corrija no sistema de origem e importe de novo.</strong>
          <ul>
            {deProducao.resultado.docInvalido.map((d) => (
              <li key={`${d.origem}${d.codigo}`}>
                {d.cliente}: {d.doc} ({d.origem} {d.codigo})
              </li>
            ))}
          </ul>
        </div>
      )}
      {deProducao?.resultado && (
        <details onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setContagem(null)}>
          <summary>Relatório completo</summary>
          <pre className="importacao__relatorio">{deProducao.resultado.relatorio.join('\n')}</pre>
        </details>
      )}
      <div className="cad-acoes-form importacao__acoes">
        {contagem !== null && (
          <span className="texto-discreto importacao__contagem">
            Fecha sozinha em {contagem} s ·{' '}
            <button type="button" className="importacao__manter" onClick={() => setContagem(null)}>
              manter aberta
            </button>
          </span>
        )}
        <button type="button" className="botao botao--primario" onClick={fecharJanela}>
          Fechar
        </button>
      </div>
    </>
  );
}
