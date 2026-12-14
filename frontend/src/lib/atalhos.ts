import type { NomeIcone } from '@/components/Icone';

/**
 * Atalhos do Início (usuário, 09/12/2026: "esses atalhos não seria melhor o usuário salvar? tipo como uma estrela
 * na opção, aí ele vai aparecer na tela inicial"). Cada tela daqui ganha uma ☆ no menu lateral; marcada, vira
 * atalho no Início do usuário (salvo no banco, acesso.usuario_atalho). Só aparece para quem pode ver a tela.
 * Tela nova que deva poder virar atalho: entra aqui.
 */
export interface Atalho {
  rotulo: string;
  descricao: string;
  icone: NomeIcone;
  /** Código da tela em acesso.tela (permissão de visualizar). */
  tela: string;
}

export const CATALOGO_ATALHOS: Record<string, Atalho> = {
  '/clientes': { rotulo: 'Buscar cliente', descricao: 'Ficha, apólices e produtos', icone: 'buscar', tela: 'pessoa' },
  '/cotacoes': { rotulo: 'Cotações', descricao: 'Quadro de cotações', icone: 'cotacoes', tela: 'cotacao' },
  '/atendimentos': { rotulo: 'Atendimentos', descricao: 'Atendimentos e sinistros', icone: 'atendimento', tela: 'atendimento' },
  '/dashboard/producao': { rotulo: 'Produção', descricao: 'Dashboard do mês e do ciclo', icone: 'producao', tela: 'dashboard_producao' },
  '/dashboard/projecao': { rotulo: 'Projeção de renovação', descricao: 'O que renova neste ciclo', icone: 'renovacoes', tela: 'dashboard_projecao' },
  '/dashboard/comparativo': { rotulo: 'Comissões', descricao: 'Mês e ano × ano passado', icone: 'percentual', tela: 'dashboard_comparativo' },
  '/dashboard/sem-vinculo': {
    rotulo: 'Comissão sem vínculo',
    descricao: 'Comissão sem apólice no sistema',
    icone: 'dashboards',
    tela: 'dashboard_sem_vinculo',
  },
  '/financeiro/parcelas-pendentes': { rotulo: 'Parcelas pendentes', descricao: 'Parcelas em aberto', icone: 'comissoes', tela: 'parcelas_pendentes' },
  '/financeiro/primeiro-pagamento': {
    rotulo: 'Pendentes do 1º pagamento',
    descricao: 'Apólices esperando o 1º pagamento',
    icone: 'comissoes',
    tela: 'pendencia_pagamento',
  },
  '/relatorios/clientes': { rotulo: 'Relatório de clientes', descricao: 'Clientes e apólices', icone: 'clientes', tela: 'relatorio_clientes' },
  '/relatorios/comissao': { rotulo: 'Relatório de comissão', descricao: 'Comissão recebida', icone: 'comissoes', tela: 'relatorio_comissao' },
  '/administrativo/pendencias': {
    rotulo: 'Pendências de importação',
    descricao: 'Esperando o administrativo',
    icone: 'integracao',
    tela: 'importacao_pendente',
  },
  '/administrativo/pendencias-documentais': {
    rotulo: 'Pendências documentais',
    descricao: 'Documentos e vistorias em aberto',
    icone: 'integracao',
    tela: 'pendencia_documento',
  },
  '/administrativo/importacao': { rotulo: 'Importar dados', descricao: 'Produção, extratos e pendentes', icone: 'integracao', tela: 'importacao' },
};

/** Sem nenhuma estrela marcada: os atalhos de antes (o que o perfil pode ver). */
export const ATALHOS_PADRAO = [
  '/clientes',
  '/cotacoes',
  '/atendimentos',
  '/dashboard/producao',
  '/dashboard/projecao',
  '/dashboard/comparativo',
  '/relatorios/comissao',
  '/administrativo/importacao',
];
