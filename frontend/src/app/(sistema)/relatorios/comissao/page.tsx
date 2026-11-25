'use client';

import { TelaRelatorio } from '@/components/relatorios/TelaRelatorio';

/**
 * Relatórios › Comissão (tela "relatorio_comissao", 13/11/2026): comissão RECEBIDA pela data do
 * recebimento (baixas + créditos sem baixa, valores corrigidos). Tela agrupada; Excel parcela a parcela.
 */
export default function Pagina(): React.JSX.Element {
  return (
    <TelaRelatorio
      chave="comissao"
      titulo="Relatório de comissão"
      descricao="Comissão recebida pela data do crédito; o Excel traz parcela a parcela"
      filtros={[
        { nome: 'de', rotulo: 'De', tipo: 'data' },
        { nome: 'ate', rotulo: 'Até', tipo: 'data' },
        { nome: 'seguradora', rotulo: 'Seguradora', tipo: 'select', opcoes: 'seguradorasQuiver', vazio: 'Todas' },
        { nome: 'ramo', rotulo: 'Ramo', tipo: 'select', opcoes: 'ramos', vazio: 'Todos' },
        { nome: 'origem', rotulo: 'Origem', tipo: 'select', opcoes: 'origens', vazio: 'Baixas + sem baixa' },
        { nome: 'agrupar', rotulo: 'Agrupar por', tipo: 'select', opcoes: 'agrupar' },
      ]}
    />
  );
}
