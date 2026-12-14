'use client';

/**
 * Marcações do cliente (usuário, 10/11/2026): destaque (VIP, Diretoria, Credi, Especial)
 * e as ocorrências (desde 11/11/2026 não marcam mais o Especial: ele é a caixinha com motivo) — o que aconteceu (problema com a
 * seguradora ou não), com data e apólice. Ocorrência não se apaga: encerra ou reabre.
 */
import { useState } from 'react';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarData, hojeIso } from '@/lib/formatos';

export interface Ocorrencia {
  id: number;
  data: string;
  descricao: string;
  ativo: boolean;
  apolice: string | null;
  criadoEm: string;
}

export interface Marcacoes {
  grupo: string;
  grupoDescricao: string | null;
  vip: boolean;
  diretoria: boolean;
  semVenda: boolean;
  /** Especial (11/11/2026): marcado de vez, com motivo, quando e quem */
  especial: boolean;
  especialMotivo: string | null;
  especialEm: string | null;
  especialPor: string | null;
  ocorrencias: Ocorrencia[];
}

/** Faixa de destaque no topo da janela do cliente. */
export function DestaqueCliente({ m, aoVerOcorrencias }: { m: Marcacoes; aoVerOcorrencias: () => void }): React.JSX.Element | null {
  if (!m.vip && !m.diretoria && !m.semVenda && !m.especial) return null;
  return (
    <div className="marcas" role="note" aria-label="Marcações do cliente">
      {m.diretoria && <span className="marca marca--diretoria">Diretoria · {m.grupo}</span>}
      {m.vip && (
        <span className="marca marca--vip" title={m.grupoDescricao ?? undefined}>
          VIP · fora da lista da Porto Atendimento
        </span>
      )}
      {m.semVenda && (
        <span className="marca marca--credi" title={m.grupoDescricao ?? undefined}>
          Credi · não vender outros seguros/serviços
        </span>
      )}
      {m.especial && (
        <button type="button" className="marca marca--especial" onClick={aoVerOcorrencias} title={`Motivo: ${m.especialMotivo ?? ''} (ver no histórico)`}>
          Especial
        </button>
      )}
    </div>
  );
}

/** Lista e registro de ocorrências (fica no fim da aba Identificação). */
export function OcorrenciasCliente({
  clienteId,
  m,
  apolices,
  aoMudar,
  podeEditar = true,
}: {
  clienteId: number;
  m: Marcacoes;
  apolices: { id: number; rotulo: string }[];
  aoMudar: (m: Marcacoes) => void;
  podeEditar?: boolean;
}): React.JSX.Element {
  const [nova, setNova] = useState<{ aberta: boolean; data: string; apoliceId: string; descricao: string }>({
    aberta: false,
    data: hojeIso(),
    apoliceId: '',
    descricao: '',
  });
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function registrar() {
    if (!nova.descricao.trim()) return setErro('Descreva o que aconteceu.');
    setOcupado(true);
    setErro(null);
    try {
      aoMudar(
        await api<Marcacoes>(`/api/clientes/${clienteId}/ocorrencias`, {
          metodo: 'POST',
          corpo: { data: nova.data, descricao: nova.descricao, apoliceId: nova.apoliceId ? Number(nova.apoliceId) : null },
        }),
      );
      setNova({ aberta: false, data: hojeIso(), apoliceId: '', descricao: '' });
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function alternar(o: Ocorrencia) {
    setOcupado(true);
    setErro(null);
    try {
      aoMudar(await api<Marcacoes>(`/api/clientes/${clienteId}/ocorrencias/${o.id}`, { metodo: 'PATCH', corpo: { ativo: !o.ativo } }));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="cliente__secao ocorrencias" id={`ocorrencias-${clienteId}`}>
      <div className="cliente__secao-cabeca">
        <h3 className="cliente__secao-titulo">Ocorrências</h3>
        {podeEditar && !nova.aberta && (
          <button type="button" className="cot__link" onClick={() => setNova((n) => ({ ...n, aberta: true }))}>
            + Ocorrência
          </button>
        )}
      </div>
      <p className="texto-discreto ocorrencias__ajuda">
        Problema com o cliente (pela seguradora ou não). Para marcar o cliente como Especial, use &quot;Cliente especial&quot; na Identificação (com o motivo).
      </p>

      {nova.aberta && (
        <div className="ocorrencias__nova">
          <div className="cad-campo">
            <label htmlFor={`oc-data-${clienteId}`}>Data</label>
            <input
              id={`oc-data-${clienteId}`}
              type="date"
              value={nova.data}
              max={hojeIso()}
              onChange={(e) => setNova((n) => ({ ...n, data: e.target.value }))}
            />
          </div>
          <div className="cad-campo">
            <label htmlFor={`oc-apolice-${clienteId}`}>Apólice (opcional)</label>
            <select id={`oc-apolice-${clienteId}`} value={nova.apoliceId} onChange={(e) => setNova((n) => ({ ...n, apoliceId: e.target.value }))}>
              <option value="">Nenhuma</option>
              {apolices.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="cad-campo ocorrencias__descricao">
            <label htmlFor={`oc-desc-${clienteId}`}>O que aconteceu</label>
            <textarea
              id={`oc-desc-${clienteId}`}
              rows={2}
              maxLength={2000}
              value={nova.descricao}
              onChange={(e) => setNova((n) => ({ ...n, descricao: e.target.value }))}
            />
          </div>
          <div className="ocorrencias__acoes">
            <button type="button" className="botao botao--discreto" onClick={() => setNova({ aberta: false, data: hojeIso(), apoliceId: '', descricao: '' })}>
              Cancelar
            </button>
            <button type="button" className="botao botao--primario" disabled={ocupado} onClick={() => void registrar()}>
              Registrar
            </button>
          </div>
        </div>
      )}

      {erro && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}

      {m.ocorrencias.length === 0 ? (
        <p className="texto-discreto">Nenhuma ocorrência.</p>
      ) : (
        <ul className="ocorrencias__lista">
          {m.ocorrencias.map((o) => (
            <li key={o.id} className={`ocorrencias__item${o.ativo ? '' : ' ocorrencias__item--encerrada'}`}>
              <div className="ocorrencias__topo">
                <strong>{formatarData(o.data)}</strong>
                {o.apolice && <small>apólice {o.apolice}</small>}
                <span className={`etiqueta ${o.ativo ? 'etiqueta--critico' : 'etiqueta--tranquilo'}`}>{o.ativo ? 'Ativa' : 'Encerrada'}</span>
                {podeEditar && (
                  <button type="button" className="cot__link" disabled={ocupado} onClick={() => void alternar(o)}>
                    {o.ativo ? 'Encerrar' : 'Reabrir'}
                  </button>
                )}
              </div>
              <p className="ocorrencias__texto">{o.descricao}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
