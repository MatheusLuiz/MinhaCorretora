'use client';

import type { OpcoesAtendimento } from '@/components/atendimentos/comum';

/**
 * Campos do SINISTRO do atendimento (usuário, 13/11/2026: "o sinistro está para o atendimento"): usados
 * ao abrir o atendimento (marcando "Abrir sinistro") e de dentro dele (detalhe › Abrir sinistro).
 * Tipo do sinistro vem do cadastro (Configurações › Atendimento › Tipos de sinistro).
 */

export interface DadosSinistro {
  tipoSinistroId: string;
  dataOcorrencia: string;
  localOcorrencia: string;
  numero: string;
  descricao: string;
}

export const SINISTRO_VAZIO: DadosSinistro = { tipoSinistroId: '', dataOcorrencia: '', localOcorrencia: '', numero: '', descricao: '' };

/** O que falta para abrir o sinistro (null = pronto). */
export const faltaNoSinistro = (s: DadosSinistro) =>
  !s.tipoSinistroId ? 'Escolha o tipo do sinistro.' : !s.dataOcorrencia ? 'Informe a data da ocorrência do sinistro.' : null;

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

export function CamposSinistro({
  valor,
  aoMudar,
  prefixo,
  opcoes,
}: {
  valor: DadosSinistro;
  aoMudar: (v: DadosSinistro) => void;
  prefixo: string;
  opcoes: OpcoesAtendimento | null;
}): React.JSX.Element {
  const muda = (campo: keyof DadosSinistro) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    aoMudar({ ...valor, [campo]: e.target.value });
  return (
    <div className="atd-sinistro-campos">
      <div className="cad-campo">
        <label htmlFor={`${prefixo}-tipo`}>
          Tipo <span className="cad-campo__obrigatorio">*</span>
        </label>
        <select id={`${prefixo}-tipo`} value={valor.tipoSinistroId} onChange={muda('tipoSinistroId')}>
          <option value="">Escolha…</option>
          {opcoes?.tiposSinistro.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </select>
      </div>
      <div className="cad-campo">
        <label htmlFor={`${prefixo}-data`}>
          Data da ocorrência <span className="cad-campo__obrigatorio">*</span>
        </label>
        <input id={`${prefixo}-data`} type="date" max={hoje()} value={valor.dataOcorrencia} onChange={muda('dataOcorrencia')} />
      </div>
      <div className="cad-campo">
        <label htmlFor={`${prefixo}-local`}>Local</label>
        <input id={`${prefixo}-local`} maxLength={300} value={valor.localOcorrencia} onChange={muda('localOcorrencia')} placeholder="Cidade, endereço…" />
      </div>
      <div className="cad-campo">
        <label htmlFor={`${prefixo}-numero`}>Nº na seguradora</label>
        <input id={`${prefixo}-numero`} maxLength={60} value={valor.numero} onChange={muda('numero')} placeholder="Se já tiver" />
      </div>
      <div className="cad-campo atd-sinistro-campos__largo">
        <label htmlFor={`${prefixo}-desc`}>O que aconteceu</label>
        <textarea id={`${prefixo}-desc`} rows={2} maxLength={4000} value={valor.descricao} onChange={muda('descricao')} />
      </div>
    </div>
  );
}
