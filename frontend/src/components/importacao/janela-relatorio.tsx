'use client';

import { Modal } from '@/components/Modal';
import { formatarDataHora } from '@/lib/formatos';
import { duracao, nomeMes, tamanho } from './comum';
import type { ContextoHistoricoImportacao } from './use-historico-importacao';

/** Relatório de uma importação do histórico, com os arquivos enviados para baixar. */
export function JanelaRelatorio({ h }: { h: ContextoHistoricoImportacao }): React.JSX.Element {
  const { aberto, setAberto, itemAberto } = h;
  return (
    <Modal
      aberto={!!aberto}
      aoFechar={() => setAberto(null)}
      titulo={itemAberto ? `Importação de ${nomeMes(itemAberto.mes)}` : 'Importação'}
      descricao={
        itemAberto
          ? `${formatarDataHora(itemAberto.criado_em)} · ${itemAberto.usuario}${itemAberto.duracao_ms ? ` · ${duracao(Math.round(itemAberto.duracao_ms / 1000))}` : ''}`
          : undefined
      }
      tamanho="largo"
    >
      {aberto && (
        <div className="modal__conteudo importacao__janela">
          {aberto.arquivos.length > 0 && (
            <p className="importacao__arquivos">
              <span className="texto-discreto">Arquivos enviados:</span>{' '}
              {aberto.arquivos.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && ', '}
                  <a href={`/api/arquivos/${a.id}/download`} download title="Baixar o arquivo enviado">
                    {a.nome}
                  </a>{' '}
                  <span className="texto-discreto">({tamanho(a.tamanho)})</span>
                </span>
              ))}
            </p>
          )}
          <pre className="importacao__relatorio">{aberto.relatorio ?? 'Carregando…'}</pre>
          <div className="cad-acoes-form">
            <button type="button" className="botao botao--primario" onClick={() => setAberto(null)}>
              Fechar
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
