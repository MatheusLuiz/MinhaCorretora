'use client';

import { TelaRelatorio } from '@/components/relatorios/TelaRelatorio';

/**
 * Relatórios › Pendências administrativas (tela "relatorio_pendencias", 13/11/2026): os cadastros do
 * Teleport e do Porto Atendimento que esperam a apólice pela importação, com o tempo de espera.
 */
export default function Pagina(): React.JSX.Element {
  return (
    <TelaRelatorio
      chave="pendencias"
      titulo="Pendências administrativas"
      descricao="Cadastros sem cotação (Teleport e Porto Atendimento) esperando a importação"
      filtros={[
        { nome: 'de', rotulo: 'Cadastro de', tipo: 'data' },
        { nome: 'ate', rotulo: 'até', tipo: 'data' },
        { nome: 'status', rotulo: 'Situação', tipo: 'select', opcoes: 'status', vazio: 'Todas' },
        { nome: 'grupo', rotulo: 'Grupo', tipo: 'select', opcoes: 'grupos', vazio: 'Todos' },
      ]}
    />
  );
}
