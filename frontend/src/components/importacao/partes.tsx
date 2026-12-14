'use client';

/** Partes da tela de importação: paginação do histórico, modelos/arquivos usados e números do resultado. */
import { formatarInteiro, formatarDataHora } from '@/lib/formatos';
import { type Resultado, type ArquivoRegistro, NOME_SISTEMA, POR_PAGINA, numerosPagina } from './comum';

/** Rodapé com o total e a navegação por todas as páginas. */
export function Paginas({ total, pagina, paginas, ir }: { total: number; pagina: number; paginas: number; ir: (p: number) => void }): React.JSX.Element {
  const inicio = total ? (pagina - 1) * POR_PAGINA + 1 : 0;
  const fim = Math.min(pagina * POR_PAGINA, total);
  return (
    <div className="cad-rodape importacao__rodape">
      <span className="texto-discreto">
        {total > POR_PAGINA ? `${formatarInteiro(inicio)}–${formatarInteiro(fim)} de ` : ''}
        {formatarInteiro(total)} {total === 1 ? 'registro' : 'registros'}
      </span>
      {paginas > 1 && (
        <nav className="importacao__paginas" aria-label="Páginas">
          <button type="button" className="importacao__pag" disabled={pagina <= 1} onClick={() => ir(pagina - 1)} aria-label="Página anterior">
            ‹
          </button>
          {numerosPagina(pagina, paginas).map((p, i) =>
            p === '…' ? (
              <span key={`r${i}`} className="importacao__pag-reticencias">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className={`importacao__pag${p === pagina ? ' importacao__pag--atual' : ''}`}
                aria-current={p === pagina ? 'page' : undefined}
                onClick={() => ir(p)}
              >
                {p}
              </button>
            ),
          )}
          <button type="button" className="importacao__pag" disabled={pagina >= paginas} onClick={() => ir(pagina + 1)} aria-label="Próxima página">
            ›
          </button>
        </nav>
      )}
    </div>
  );
}

/** Etiquetas "Quiver" / "Teleport" dos modelos usados (sem repetir). */
export function Modelos({ arquivos }: { arquivos: ArquivoRegistro[] }): React.JSX.Element {
  // Só os relatórios ENVIADOS naquela importação; o reaproveitado aparece no título (mouse em cima).
  const usados = (['quiver', 'teleport'] as const).filter((s) => arquivos.some((a) => a.sistema === s && !a.reaproveitado));
  if (!usados.length) return <span className="texto-discreto">—</span>;
  return (
    <span className="importacao__modelos">
      {usados.map((s) => (
        <span
          key={s}
          className={`importacao__modelo importacao__modelo--${s}`}
          title={[...arquivos.filter((a) => a.sistema === s && !a.reaproveitado).map((a) => `${a.modelo ?? NOME_SISTEMA[s]}: ${a.nome}`)].join('\n')}
        >
          {NOME_SISTEMA[s]}
        </span>
      ))}
    </span>
  );
}

/** Coluna Arquivo do histórico: o(s) relatório(s) enviado(s) naquela importação (01/12/2026). */
export function ArquivosEnviados({ arquivos }: { arquivos: ArquivoRegistro[] }): React.JSX.Element {
  const enviados = arquivos.filter((a) => !a.reaproveitado);
  if (!enviados.length) return <span className="texto-discreto">—</span>;
  return (
    <span title={enviados.map((a) => a.nome).join('\n')}>
      {enviados[0]!.nome}
      {enviados.length > 1 && <span className="texto-discreto"> +{enviados.length - 1}</span>}
    </span>
  );
}

/**
 * Arquivos ENVIADOS, com o modelo reconhecido e quantas linhas cada um tem. O relatório do mês reaproveitado para casar
 * (ex.: o Quiver já importado quando só o Teleport foi enviado) não aparece (usuário, 07/12/2026: "as informações são
 * somente do teleport ... somente não deve exibir o nome do quiver").
 */
export function ListaArquivos({ arquivos }: { arquivos: ArquivoRegistro[] }): React.JSX.Element {
  return (
    <ul className="importacao__lista-modal">
      {arquivos
        .filter((a) => !a.reaproveitado)
        .map((a) => (
          <li key={a.nome}>
            {a.sistema ? <span className={`importacao__modelo importacao__modelo--${a.sistema}`}>{NOME_SISTEMA[a.sistema]}</span> : null}
            <span className="importacao__lista-nome" title={a.nome}>
              {a.modelo ?? a.nome}
              {a.reaproveitado && (
                <span
                  className="importacao__ja-importado"
                  title={`Não foi enviado agora: é o ${a.nome} importado${a.importado_em ? ` em ${formatarDataHora(a.importado_em)}` : ''}`}
                >
                  já importado{a.importado_em ? ` ${formatarDataHora(a.importado_em)}` : ''}
                </span>
              )}
            </span>
            {a.linhas != null && <span className="texto-discreto">{formatarInteiro(a.linhas)} linhas</span>}
          </li>
        ))}
    </ul>
  );
}

/** enviouQuiver = false: só o Teleport foi enviado; os números não citam o Quiver (usuário, 07/12/2026). */
export function NumerosResultado({ resultado, enviouQuiver = true }: { resultado: Resultado; enviouQuiver?: boolean }): React.JSX.Element {
  return (
    <div className="numeros numeros--compacto">
      <div className="numero">
        <span className="numero__rotulo">Apólices</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.apolices)}</strong>
        <span className="numero__nota">
          {enviouQuiver
            ? `Quiver ${formatarInteiro(resultado.numeros.quiver)} + Teleport ${formatarInteiro(resultado.numeros.soTeleport)}`
            : `do mês, ${formatarInteiro(resultado.numeros.soTeleport)} só no Teleport`}
        </span>
      </div>
      <div className="numero">
        <span className="numero__rotulo">Teleport casadas</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.teleportCasadas)}</strong>
        <span className="numero__nota">de {formatarInteiro(resultado.numeros.teleport)}</span>
      </div>
      <div className="numero">
        <span className="numero__rotulo">Clientes</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.clientes)}</strong>
        <span className="numero__nota">{formatarInteiro(resultado.numeros.rejeitados)} rejeitados (CPF/CNPJ)</span>
      </div>
      <div className="numero">
        <span className="numero__rotulo">Canceladas</span>
        <strong className="numero__valor">{formatarInteiro(resultado.numeros.canceladas)}</strong>
        <span className="numero__nota">{formatarInteiro(resultado.numeros.pendentes)} pendentes</span>
      </div>
      {resultado.gravado && (
        <div className="numero">
          <span className="numero__rotulo">Gravadas</span>
          <strong className="numero__valor">{formatarInteiro(resultado.gravado.apolices ?? 0)}</strong>
          <span className="numero__nota">
            {formatarInteiro(resultado.gravado.puladas ?? 0)} já existiam
            {(resultado.gravado.pendenciasPagamento ?? 0) + (resultado.gravado.pendenciasVistoria ?? 0) > 0 &&
              ` · pendências: ${formatarInteiro(resultado.gravado.pendenciasPagamento ?? 0)} de 1º pagamento, ${formatarInteiro(resultado.gravado.pendenciasVistoria ?? 0)} de vistoria`}
          </span>
        </div>
      )}
      {resultado.gravado && ((resultado.gravado.completadas ?? 0) > 0 || (resultado.gravado.unificadas ?? 0) > 0) && (
        <div
          className="numero"
          title={`Já gravadas: completadas só onde estava vazio (vendedor, loja, canal…).${enviouQuiver ? ' Unificadas: a do Quiver que já tinha entrado como só Teleport.' : ''}`}
        >
          <span className="numero__rotulo">Completadas</span>
          <strong className="numero__valor">{formatarInteiro(resultado.gravado.completadas ?? 0)}</strong>
          <span className="numero__nota">
            {formatarInteiro(resultado.gravado.unificadas ?? 0)} unificadas
            {(resultado.gravado.vendedorMantido ?? 0) > 0 ? ` · ${formatarInteiro(resultado.gravado.vendedorMantido ?? 0)} vendedor mantido` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
