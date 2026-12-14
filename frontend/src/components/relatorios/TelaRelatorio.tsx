'use client';

import { useEffect, useState } from 'react';

import { CabecalhoPainel } from '@/components/Titulo';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, formatarDocumento, formatarInteiro, formatarMoeda, formatarTelefone } from '@/lib/formatos';

/**
 * Tela de um relatório do menu Relatórios (usuário, 13/11/2026: "crie uma opção de relatórios, ali
 * dentro deve ter clientes, comissão, pendências administrativas").
 *
 * Mesmo desenho para todos (dashboards mínimos): filtros no cabeçalho, 3 números, a tabela e
 * "Exportar Excel" (todas as linhas, mesmos filtros). O backend (routes/relatorios.ts) devolve
 * colunas com o tipo de cada uma, então esta tela não sabe qual relatório está mostrando.
 */

type Tipo = 'texto' | 'documento' | 'telefone' | 'data' | 'moeda' | 'inteiro' | 'percentual';
type Celula = string | number | null;

interface Resposta {
  resumo: { rotulo: string; valor: number | null; tipo: 'moeda' | 'inteiro'; nota?: string }[];
  colunas: { titulo: string; tipo: Tipo }[];
  linhas: Celula[][];
  total: number;
  opcoes: Record<string, { valor: string; rotulo: string }[]>;
  filtros: Record<string, string>;
  planilhaDetalhada: boolean;
}

/** Filtro do cabeçalho: select (opções vindas do backend) ou data. */
export interface FiltroRelatorio {
  nome: string;
  rotulo: string;
  tipo: 'select' | 'data';
  /** Chave em `opcoes` da resposta (select). */
  opcoes?: string;
  /** Texto da opção vazia (select); ausente = select sem opção vazia. */
  vazio?: string;
}

const NUMERICO: Tipo[] = ['moeda', 'inteiro', 'percentual'];

function formatar(v: Celula, tipo: Tipo): string {
  if (v === null || v === '') return '—';
  switch (tipo) {
    case 'moeda':
      return formatarMoeda(Number(v));
    case 'inteiro':
      return Number.isInteger(Number(v)) ? formatarInteiro(Number(v)) : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    case 'percentual':
      return `${(Number(v) * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    case 'data':
      return formatarData(String(v));
    case 'documento':
      return formatarDocumento(String(v));
    case 'telefone':
      return formatarTelefone(String(v));
    default:
      return String(v);
  }
}

const formatarNumero = (n: Resposta['resumo'][number]) =>
  n.valor === null ? '—' : n.tipo === 'moeda' ? formatarMoeda(n.valor) : Number.isInteger(n.valor) ? formatarInteiro(n.valor) : n.valor.toLocaleString('pt-BR');

export function TelaRelatorio({
  chave,
  titulo,
  descricao,
  filtros,
  acoes,
  versao = 0,
}: {
  /** clientes | comissao | pendencias (/api/relatorios/<chave>) */
  chave: string;
  titulo: string;
  descricao: string;
  filtros: FiltroRelatorio[];
  /** Botões extras ao lado do Exportar (ex.: Financeiro: enviar o relatório). */
  acoes?: React.ReactNode;
  /** Mudar este número recarrega os dados (ex.: depois de enviar um arquivo). */
  versao?: number;
}): React.JSX.Element {
  const [valores, setValores] = useState<Record<string, string>>({});
  const [dados, setDados] = useState<{ qs: string; r: Resposta } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const qs = new URLSearchParams(Object.entries(valores).filter(([, v]) => v)).toString();
  const carregando = dados?.qs !== qs;

  useEffect(() => {
    let cancelado = false;
    api<Resposta>(`/api/relatorios/${chave}${qs ? `?${qs}` : ''}`)
      .then((r) => {
        if (cancelado) return;
        setDados({ qs, r });
        setErro(null);
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [chave, qs, versao]);

  const r = dados?.r;
  /** Valor mostrado no filtro: o escolhido ou o que o backend aplicou (ex.: período padrão). */
  const valorDe = (nome: string) => valores[nome] ?? r?.filtros[nome] ?? '';
  // A planilha leva os filtros aplicados (inclusive os padrões do backend).
  const qsPlanilha = new URLSearchParams(Object.entries({ ...(r?.filtros ?? {}), ...valores }).filter(([, v]) => v)).toString();

  const cabecalhoFiltros = (
    <div className="filtro-periodo relatorio__filtros">
      {filtros.map((f) => (
        <label key={f.nome} className="ver-por">
          {f.rotulo}
          {f.tipo === 'data' ? (
            <input type="date" value={valorDe(f.nome)} onChange={(e) => setValores((v) => ({ ...v, [f.nome]: e.target.value }))} />
          ) : (
            <select value={valorDe(f.nome)} onChange={(e) => setValores((v) => ({ ...v, [f.nome]: e.target.value }))} disabled={!r}>
              {f.vazio !== undefined && <option value="">{f.vazio}</option>}
              {(r?.opcoes[f.opcoes ?? f.nome] ?? []).map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          )}
        </label>
      ))}
      <a
        className={`botao botao--discreto${!r?.total ? ' botao--inativo' : ''}`}
        href={`/api/relatorios/${chave}/exportar${qsPlanilha ? `?${qsPlanilha}` : ''}`}
        download
        aria-disabled={!r?.total}
        title={
          r?.planilhaDetalhada ? 'Baixar em Excel, linha a linha (com os filtros escolhidos)' : 'Baixar todas as linhas em Excel (com os filtros escolhidos)'
        }
      >
        Exportar Excel
      </a>
      {acoes}
    </div>
  );

  return (
    <div className="painel painel--tela relatorio">
      <CabecalhoPainel titulo={titulo} descricao={descricao} />
      {cabecalhoFiltros}

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      <div className="numeros numeros--compacto">
        {(r?.resumo ?? [{ rotulo: '…', valor: 0, tipo: 'inteiro' as const }]).map((n) => (
          <div key={n.rotulo} className="numero">
            <span className="numero__rotulo">{n.rotulo}</span>
            <strong className={`numero__valor${n.tipo === 'moeda' ? ' numero__valor--menor' : ''}`}>{r ? formatarNumero(n) : '—'}</strong>
            {n.nota && <span className="numero__nota">{n.nota}</span>}
          </div>
        ))}
      </div>

      <div className="cad-tabela tabela-rolante relatorio__tabela" aria-busy={carregando}>
        <table className="tabela">
          <thead>
            <tr>
              {(r?.colunas ?? []).map((c) => (
                <th key={c.titulo} className={NUMERICO.includes(c.tipo) ? 'tabela__num' : undefined}>
                  {c.titulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r?.linhas.map((l, i) => (
              <tr key={i}>
                {l.map((v, j) => {
                  const tipo = r.colunas[j]!.tipo;
                  return (
                    <td key={j} className={NUMERICO.includes(tipo) ? 'tabela__num' : tipo === 'documento' ? 'tabela__mono' : undefined}>
                      {formatar(v, tipo)}
                    </td>
                  );
                })}
              </tr>
            ))}
            {r && r.linhas.length === 0 && (
              <tr>
                <td colSpan={r.colunas.length} className="texto-discreto relatorio__vazio">
                  Nada encontrado com esses filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {r && r.total > r.linhas.length && (
        <p className="texto-discreto relatorio__rodape">
          Mostrando {formatarInteiro(r.linhas.length)} de {formatarInteiro(r.total)} — o Excel traz todas.
        </p>
      )}
    </div>
  );
}
