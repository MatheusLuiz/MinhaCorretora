'use client';

import { BarraEnvio } from './barra-envio';
import { JanelaImportacao } from './janela-importacao';
import { JanelaRelatorio } from './janela-relatorio';
import { TabelaHistorico } from './tabela-historico';
import { usePainelImportacao } from './use-painel-importacao';

/**
 * Configurações › Importação › Importar dados (usuário, 11/11/2026).
 * Envia os relatórios do mês (Quiver: Análise de Produção — obrigatório; Teleport: Produção Geral),
 * o sistema reconhece o MODELO de cada arquivo, Simula (não grava) e Importa. A importação roda em
 * segundo plano no backend; a tela acompanha o andamento. Embaixo, o histórico.
 *
 * Estado e ações: use-painel-importacao.tsx (e o histórico em use-historico-importacao.tsx); as partes
 * recebem `p` (a tela) ou `h` (o histórico).
 */
export function PainelImportacao(): React.JSX.Element {
  const p = usePainelImportacao();
  const { erro, janela, h } = p;
  return (
    <div className="cad importacao">
      {erro && !janela && (
        <p className="alerta alerta--erro" role="alert">
          {erro}
        </p>
      )}
      <BarraEnvio p={p} />
      <TabelaHistorico h={h} />
      <JanelaRelatorio h={h} />
      <JanelaImportacao p={p} />
    </div>
  );
}
