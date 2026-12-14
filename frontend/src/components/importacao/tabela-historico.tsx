'use client';

import { formatarDataHora, formatarInteiro } from '@/lib/formatos';
import { type LinhaHistorico, nomeMes, SITUACAO_ENVIO, tamanho } from './comum';
import { FiltroColuna, ListaValores } from './FiltroColuna';
import { ArquivosEnviados, Modelos, Paginas } from './partes';
import type { ContextoHistoricoImportacao } from './use-historico-importacao';

/**
 * Histórico único: importações de produção e relatórios de comissão enviados, com filtro e ordem pelo
 * funil de cada cabeçalho e páginas. Clicar numa importação abre o relatório (JanelaRelatorio).
 */
export function TabelaHistorico({ h }: { h: ContextoHistoricoImportacao }): React.JSX.Element {
  const {
    historico,
    enviosComissao,
    filtros,
    setFiltros,
    filtrar,
    funil,
    limparFiltros,
    filtrando,
    opcoesOrigem,
    opcoesSituacao,
    opcoesQuem,
    linhas,
    linhasFiltradas,
    linhasPagina,
    paginas,
    pagAtual,
    setPag,
  } = h;
  return (
    <section className="importacao__aba" aria-label="Histórico">
      <h3 className="importacao__titulo">Histórico</h3>
      <div className="tabela-rolante cad-tabela">
        <table className="tabela importacao__tabela">
          <thead>
            <tr>
              <th>
                <FiltroColuna
                  rotulo="Quando"
                  {...funil('quando', !!(filtros.de || filtros.ate), () => setFiltros((f) => ({ ...f, de: '', ate: '' })))}
                  rotuloAsc="Mais antigo primeiro"
                  rotuloDesc="Mais recente primeiro"
                >
                  <label className="filtro-col__campo">
                    De
                    <input type="date" value={filtros.de} max={filtros.ate || undefined} onChange={(e) => filtrar('de', e.target.value)} />
                  </label>
                  <label className="filtro-col__campo">
                    Até
                    <input type="date" value={filtros.ate} min={filtros.de || undefined} onChange={(e) => filtrar('ate', e.target.value)} />
                  </label>
                </FiltroColuna>
              </th>
              <th>
                <FiltroColuna rotulo="Origem" {...funil('origem', filtros.origem !== null, () => filtrar('origem', null))}>
                  <ListaValores valores={opcoesOrigem} selecionados={filtros.origem} aoMudar={(s) => filtrar('origem', s)} />
                </FiltroColuna>
              </th>
              <th>
                <FiltroColuna rotulo="O quê" {...funil('oque', filtros.oque !== null, () => filtrar('oque', null))}>
                  <ListaValores valores={['Comissão', 'Produção']} selecionados={filtros.oque} aoMudar={(s) => filtrar('oque', s)} />
                </FiltroColuna>
              </th>
              <th>
                <FiltroColuna rotulo="Arquivo" {...funil('arquivo', !!filtros.arquivo, () => filtrar('arquivo', ''))}>
                  <label className="filtro-col__campo">
                    Nome contém
                    <input type="search" value={filtros.arquivo} onChange={(e) => filtrar('arquivo', e.target.value)} placeholder="parte do nome…" autoFocus />
                  </label>
                </FiltroColuna>
              </th>
              <th>
                <FiltroColuna rotulo="Situação" {...funil('situacao', filtros.situacao !== null, () => filtrar('situacao', null))}>
                  <ListaValores valores={opcoesSituacao} selecionados={filtros.situacao} aoMudar={(s) => filtrar('situacao', s)} />
                </FiltroColuna>
              </th>
              <th>
                <FiltroColuna rotulo="Resultado" {...funil('resultado', false)} rotuloAsc="Menor primeiro" rotuloDesc="Maior primeiro" />
              </th>
              <th>
                <FiltroColuna rotulo="Quem" {...funil('quem', filtros.quem !== null, () => filtrar('quem', null))}>
                  <ListaValores valores={opcoesQuem} selecionados={filtros.quem} aoMudar={(s) => filtrar('quem', s)} />
                </FiltroColuna>
              </th>
            </tr>
          </thead>
          <tbody>
            {(historico === null || enviosComissao === null) && <LinhaAviso texto="Carregando…" />}
            {historico && enviosComissao && !linhas.length && <LinhaAviso texto="Nada importado ou enviado pela tela ainda." />}
            {linhas.length > 0 && !linhasFiltradas.length && <LinhaAviso texto="Nada encontrado com esses filtros." />}
            {linhasPagina.map((l) =>
              l.tipo === 'importacao' ? <LinhaImportacao key={`i${l.h.id}`} l={l} h={h} /> : <LinhaComissao key={`c${l.e.id}`} l={l} />,
            )}
          </tbody>
        </table>
      </div>
      {filtrando && (
        <button type="button" className="importacao__limpar" onClick={limparFiltros}>
          × Limpar filtros e ordem
        </button>
      )}
      <Paginas total={linhasFiltradas.length} pagina={pagAtual} paginas={paginas} ir={setPag} />
    </section>
  );
}

function LinhaAviso({ texto }: { texto: string }): React.JSX.Element {
  return (
    <tr>
      <td colSpan={7} className="cad-vazio">
        {texto}
      </td>
    </tr>
  );
}

/** Importação de produção: clicar abre o relatório e os arquivos para baixar. */
function LinhaImportacao({ l, h }: { l: Extract<LinhaHistorico, { tipo: 'importacao' }>; h: ContextoHistoricoImportacao }): React.JSX.Element {
  const { abrir } = h;
  return (
    <tr
      className="cad-linha--clicavel"
      tabIndex={0}
      onClick={() => void abrir(l.h.id)}
      onKeyDown={(e) => e.key === 'Enter' && void abrir(l.h.id)}
      title="Clique para ver o relatório e baixar os arquivos"
    >
      <td className="importacao__nowrap">{formatarDataHora(l.h.criado_em)}</td>
      <td>
        <Modelos arquivos={l.h.arquivos} />
      </td>
      <td className="importacao__nowrap">Produção de {nomeMes(l.h.mes)}</td>
      <td className="importacao__arquivo-cel">
        <ArquivosEnviados arquivos={l.h.arquivos} />
      </td>
      <td>{l.h.situacao === 'erro' ? <span className="etiqueta etiqueta--critico">Erro</span> : <span className="etiqueta etiqueta--ok">Concluída</span>}</td>
      <td className="importacao__nowrap">
        {l.h.numeros ? `${formatarInteiro(l.h.numeros.apolices)} apólices` : '—'}
        {l.h.gravado ? <span className="texto-discreto"> · {formatarInteiro(l.h.gravado.apolices ?? 0)} gravadas</span> : null}
      </td>
      <td>{l.h.usuario}</td>
    </tr>
  );
}

/** Relatório de comissão enviado: o nome baixa o arquivo; a observação aparece ao passar o mouse. */
function LinhaComissao({ l }: { l: Extract<LinhaHistorico, { tipo: 'comissao' }> }): React.JSX.Element {
  return (
    <tr title={l.e.observacao ?? undefined}>
      <td className="importacao__nowrap">{formatarDataHora(l.e.enviado_em)}</td>
      <td>
        <span className="importacao__modelo importacao__modelo--comissao">{l.e.seguradora}</span>
      </td>
      <td>Comissão</td>
      <td className="importacao__arquivo-cel">
        <a href={`/api/arquivos/${l.e.arquivo_id}/download`} download title={`Baixar ${l.e.nome}`}>
          {l.e.nome}
        </a>
      </td>
      <td>
        <span className={`etiqueta ${l.e.situacao === 'importado' ? 'etiqueta--ok' : 'etiqueta--tranquilo'}`}>{SITUACAO_ENVIO[l.e.situacao]}</span>
      </td>
      <td className="texto-discreto importacao__nowrap">{tamanho(l.e.tamanho)}</td>
      <td>{l.e.usuario}</td>
    </tr>
  );
}
