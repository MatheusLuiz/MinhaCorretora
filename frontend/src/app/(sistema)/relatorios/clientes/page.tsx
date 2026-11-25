'use client';

import { TelaRelatorio } from '@/components/relatorios/TelaRelatorio';

/** Relatórios › Clientes (tela "relatorio_clientes", 13/11/2026): contato, cidade e carteira vigente. */
export default function Pagina(): React.JSX.Element {
  return (
    <TelaRelatorio
      chave="clientes"
      titulo="Relatório de clientes"
      descricao="Contato, cidade e carteira vigente de cada cliente"
      filtros={[
        { nome: 'situacao', rotulo: 'Situação', tipo: 'select', opcoes: 'situacoes', vazio: 'Todas' },
        { nome: 'ramo', rotulo: 'Ramo vigente', tipo: 'select', opcoes: 'ramos', vazio: 'Todos' },
        { nome: 'seguradora', rotulo: 'Seguradora', tipo: 'select', opcoes: 'seguradoras', vazio: 'Todas' },
        { nome: 'grupo', rotulo: 'Grupo', tipo: 'select', opcoes: 'grupos', vazio: 'Todos' },
      ]}
    />
  );
}
