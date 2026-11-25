'use client';

import { useEffect, useRef, useState } from 'react';

import { PainelCadastro } from '@/components/cadastros/PainelCadastro';
import { Icone, type NomeIcone } from '@/components/Icone';
import { Modal } from '@/components/Modal';
import { PainelAuditoria } from './PainelAuditoria';
import { PainelIntegracoes, PainelTesteConsultas } from './PainelIntegracoes';
import { PainelModelosImportacao } from './PainelModelosImportacao';
import { PainelPerfis } from './PainelPerfis';
import { PainelUsuarios } from './PainelUsuarios';
import { PainelVariaveisControle } from './PainelVariaveisControle';

interface Opcao {
  chave: string;
  rotulo: string;
  descricao: string;
  icone: NomeIcone;
  /** Código da tela em acesso.tela; a opção aparece se o perfil puder VISUALIZÁ-LA. */
  tela: string;
  /** false = ainda não construída (mostra "Ainda não implementado"). */
  disponivel: boolean;
  /**
   * O que abre no nível 3. String = cadastro do motor genérico (recurso do
   * backend em backend/src/cadastros/definicoes.ts); senão, painel próprio.
   */
  painel: string | (() => React.ReactNode);
}

interface Card {
  chave: string;
  rotulo: string;
  descricao: string;
  icone: NomeIcone;
  opcoes: Opcao[];
}

/**
 * Configurações organizadas em CARDS. Cada card agrupa as opções de um
 * assunto; clicar no card mostra as opções, clicar na opção abre o painel.
 * Card novo ou opção nova: acrescentar aqui (e a tela em acesso.tela, se
 * precisar de permissão própria).
 */
export const CARDS_CONFIGURACAO: Card[] = [
  {
    chave: 'seguradoras',
    rotulo: 'Seguradoras',
    descricao: 'Companhias, ramos e como os seguros são classificados',
    icone: 'seguradoras',
    opcoes: [
      {
        chave: 'seguradoras',
        rotulo: 'Seguradoras',
        descricao: 'Companhias com quem a corretora trabalha',
        icone: 'seguradoras',
        tela: 'seguradora',
        disponivel: true,
        painel: 'seguradoras',
      },
      {
        chave: 'ramos',
        rotulo: 'Ramos',
        descricao: 'Auto, vida, residencial, empresarial...',
        icone: 'carteira',
        tela: 'ramo',
        disponivel: true,
        painel: 'ramos',
      },
      {
        chave: 'status-seguro',
        rotulo: 'Status de seguro',
        descricao: 'Pendente, Vigente, Cancelada, Vencida',
        icone: 'apolices',
        tela: 'status_apolice',
        disponivel: true,
        painel: 'status-seguro',
      },
      {
        chave: 'tipos-seguro',
        rotulo: 'Tipos de seguro',
        descricao: 'Prospecção, Seguro novo ou Renovação',
        icone: 'renovacoes',
        tela: 'tipo_seguro',
        disponivel: true,
        painel: 'tipos-seguro',
      },
      {
        // Usuário, 24/11/2026: opções do Quiver ("Forma de recebimento da comissão").
        chave: 'formas-recebimento',
        rotulo: 'Formas de recebimento',
        descricao: 'Como a comissão é recebida da seguradora',
        icone: 'comissoes',
        tela: 'forma_recebimento',
        disponivel: true,
        painel: 'formas-recebimento',
      },
    ],
  },
  {
    // Grupo de produção é da apólice (usuário, 09/11/2026).
    chave: 'apolices',
    rotulo: 'Apólices',
    descricao: 'Como as apólices são classificadas',
    icone: 'apolices',
    opcoes: [
      {
        chave: 'grupos-producao',
        rotulo: 'Grupos de produção',
        descricao: 'Escritório, Teleport - Loja, Teleport - Escritório, Credi: grupo da apólice (calculado)',
        icone: 'producao',
        tela: 'grupo_producao',
        disponivel: true,
        painel: 'grupos-producao',
      },
      // Canal e unidade (usuário, 10/11/2026): padronização do "grupo de produção" do Quiver.
      {
        chave: 'canais-venda',
        rotulo: 'Canais de venda',
        descricao: 'Teleport, Credi, Porto Atendimento... (sem canal = Escritório)',
        icone: 'producao',
        tela: 'canal_venda',
        disponivel: true,
        painel: 'canais-venda',
      },
      {
        chave: 'pas-credi',
        rotulo: 'PAs da Credi',
        descricao: 'Postos de atendimento da Credi (Capinzal...): local do canal Credi (informado na produção)',
        icone: 'producao',
        tela: 'pa_credi',
        disponivel: true,
        painel: 'pas-credi',
      },
    ],
  },
  {
    chave: 'clientes',
    rotulo: 'Clientes',
    descricao: 'Como os clientes são classificados e agrupados',
    icone: 'clientes',
    opcoes: [
      {
        chave: 'status-cliente',
        rotulo: 'Status de cliente',
        descricao: 'Ativo, Inativo (calculados pelo sistema)',
        icone: 'painel',
        tela: 'status_cliente',
        disponivel: true,
        painel: 'status-cliente',
      },
      {
        chave: 'grupos-cliente',
        rotulo: 'Grupos de origem',
        descricao: 'Escritório, Loja, Credi, Diretoria 1, Diretoria 2: de onde veio o cliente',
        icone: 'clientes',
        tela: 'grupo_cliente',
        disponivel: true,
        painel: 'grupos-cliente',
      },
    ],
  },
  {
    // Usuário, 13/11/2026: "assuntos que não conseguimos pré-cadastrar nas configurações".
    chave: 'atendimento',
    rotulo: 'Atendimento',
    descricao: 'Listas usadas ao abrir atendimentos e sinistros',
    icone: 'sinistros',
    opcoes: [
      {
        chave: 'assuntos-atendimento',
        rotulo: 'Assuntos de atendimento',
        descricao: 'Aviso de sinistro, 2ª via, endosso... (e quais já abrem sinistro)',
        icone: 'apolices',
        tela: 'assunto_atendimento',
        disponivel: true,
        painel: 'assuntos-atendimento',
      },
      {
        chave: 'tipos-sinistro',
        rotulo: 'Tipos de sinistro',
        descricao: 'Colisão, roubo, furto, vidros, incêndio...',
        icone: 'sinistros',
        tela: 'tipo_sinistro',
        disponivel: true,
        painel: 'tipos-sinistro',
      },
    ],
  },
  {
    // Estrutura de lojas (usuário, 10/11/2026): carga do DTWH (backend/scripts/importar-lojas-dtwh.ts).
    chave: 'lojas',
    rotulo: 'Lojas',
    descricao: 'Concessionárias do grupo, bandeiras, vendedores e produtores',
    icone: 'inicio',
    opcoes: [
      {
        chave: 'lojas',
        rotulo: 'Lojas',
        descricao: 'Concessionárias do grupo (bandeira, CNPJ, cidade)',
        icone: 'inicio',
        tela: 'loja',
        disponivel: true,
        painel: 'lojas',
      },
      {
        chave: 'bandeiras',
        rotulo: 'Bandeiras',
        descricao: 'VW, BYD, Honda, Audi...',
        icone: 'carteira',
        tela: 'bandeira',
        disponivel: true,
        painel: 'bandeiras',
      },
      // Vendedores das concessionárias (carga do DTWH) x quem produz seguro pelas lojas (usuário, 10/11/2026).
      {
        chave: 'funcionarios-loja',
        rotulo: 'Funcionários de loja',
        descricao: 'Vendedores das concessionárias (do DTWH)',
        icone: 'clientes',
        tela: 'funcionario_loja',
        disponivel: true,
        painel: 'funcionarios-loja',
      },
      {
        chave: 'produtores-loja',
        rotulo: 'Produtores de loja',
        descricao: 'Quem produz seguro pelas lojas (Teleport): produtor da cotação e da apólice',
        icone: 'producao',
        tela: 'produtor_loja',
        disponivel: true,
        painel: 'produtores-loja',
      },
    ],
  },
  {
    chave: 'enderecos',
    rotulo: 'Endereços',
    descricao: 'Estados, municípios e logradouros',
    icone: 'inicio',
    opcoes: [
      { chave: 'estados', rotulo: 'Estados', descricao: 'Unidades da federação (UF)', icone: 'carteira', tela: 'estado', disponivel: true, painel: 'estados' },
      {
        chave: 'municipios',
        rotulo: 'Municípios',
        descricao: 'Cidades, por estado',
        icone: 'seguradoras',
        tela: 'municipio',
        disponivel: true,
        painel: 'municipios',
      },
      {
        chave: 'logradouros',
        rotulo: 'Logradouros',
        descricao: 'Ruas, avenidas... com bairro e CEP',
        icone: 'apolices',
        tela: 'logradouro',
        disponivel: true,
        painel: 'logradouros',
      },
    ],
  },
  {
    chave: 'acessos',
    rotulo: 'Acessos',
    descricao: 'Quem entra no sistema e o que cada um pode fazer',
    icone: 'perfis',
    opcoes: [
      {
        chave: 'usuarios',
        rotulo: 'Usuários',
        descricao: 'Quem acessa o sistema, perfil e setor de cada um',
        icone: 'clientes',
        tela: 'usuario',
        disponivel: true,
        painel: () => <PainelUsuarios />,
      },
      {
        chave: 'perfis',
        rotulo: 'Perfis e permissões',
        descricao: 'O que cada perfil pode ver, incluir, editar e excluir',
        icone: 'perfis',
        tela: 'perfil',
        disponivel: true,
        painel: () => <PainelPerfis />,
      },
      {
        chave: 'funcionarios',
        rotulo: 'Funcionários',
        descricao: 'Equipe da corretora: cargo, setor, e-mail e nascimento',
        icone: 'clientes',
        tela: 'funcionario',
        disponivel: true,
        painel: 'funcionarios',
      },
      {
        chave: 'setores',
        rotulo: 'Setores',
        descricao: 'Comercial, Renovação, Sinistro, Financeiro, Diretoria',
        icone: 'painel',
        tela: 'setor',
        disponivel: true,
        painel: 'setores',
      },
    ],
  },
  {
    chave: 'integracoes',
    rotulo: 'Integrações',
    descricao: 'APIs externas de consulta',
    icone: 'integracao',
    opcoes: [
      {
        chave: 'apis',
        rotulo: 'APIs externas',
        descricao: 'CEP, CPF, CNPJ, IBGE e seguradoras, com prioridade, reserva e botão Testar',
        icone: 'integracao',
        tela: 'integracao',
        disponivel: true,
        painel: () => <PainelIntegracoes />,
      },
      {
        chave: 'testar-consultas',
        rotulo: 'Testar consultas',
        descricao: 'CEP, CPF e CNPJ pelo caminho completo do sistema (banco, cache, APIs)',
        icone: 'auditoria',
        tela: 'integracao',
        disponivel: true,
        painel: () => <PainelTesteConsultas />,
      },
    ],
  },
  {
    // Importação de dados (usuário, 11/11/2026). Importar dados foi para o menu Administrativo; os
    // modelos continuam aqui (usuário, 13/11/2026).
    chave: 'importacao',
    rotulo: 'Importação',
    descricao: 'Modelos dos relatórios do Quiver e do Teleport',
    icone: 'cadastros',
    opcoes: [
      {
        chave: 'modelos-importacao',
        rotulo: 'Modelos de importação',
        descricao: 'Sistemas (Quiver, Teleport): dados de cada um e os modelos de relatório aceitos',
        icone: 'apolices',
        tela: 'importacao_modelo',
        disponivel: true,
        // Sistemas → janela com abas Dados / Modelos (usuário, 16/11/2026)
        painel: () => <PainelModelosImportacao />,
      },
    ],
  },
  {
    // Auditoria mora aqui (usuário, 06/11/2026). Cada opção segue com a
    // permissão da sua tela: variavel_controle e auditoria.
    chave: 'sistema',
    rotulo: 'Sistema',
    descricao: 'Variáveis de controle e auditoria (alterações e acessos)',
    icone: 'configuracoes',
    opcoes: [
      {
        chave: 'variaveis-controle',
        rotulo: 'Variáveis de controle',
        descricao: 'Liga/desliga recursos, ex.: consulta de CEP por API',
        icone: 'configuracoes',
        tela: 'variavel_controle',
        disponivel: true,
        painel: () => <PainelVariaveisControle />,
      },
      {
        chave: 'alteracoes',
        rotulo: 'Alterações de dados',
        descricao: 'Auditoria: quem alterou o quê, quando e de onde (só consulta)',
        icone: 'auditoria',
        tela: 'auditoria',
        disponivel: true,
        painel: () => <PainelAuditoria tipo="alteracoes" />,
      },
      {
        chave: 'acessos-sistema',
        rotulo: 'Acessos ao sistema',
        descricao: 'Auditoria: logins, saídas, falhas de login e acessos negados',
        icone: 'sair',
        tela: 'auditoria',
        disponivel: true,
        painel: () => <PainelAuditoria tipo="acessos" />,
      },
    ],
  },
];

/** Cards com ao menos uma opção visível para o perfil (só as opções visíveis). Vazio = sem botão Configurações. */
export function cardsVisiveis(telasVisiveis: string[]): Card[] {
  return CARDS_CONFIGURACAO.flatMap((card) => {
    const opcoes = card.opcoes.filter((o) => telasVisiveis.includes(o.tela));
    return opcoes.length > 0 ? [{ ...card, opcoes }] : [];
  });
}

/**
 * Configurações em modal, e não em página (modelo do projeto antigo):
 * configuração é tarefa lateral, o usuário volta para a tela em que estava
 * sem perder rolagem nem filtros.
 *
 * Três níveis dentro do modal: cards › opções do card › painel da opção.
 * A trilha no topo ("Configurações › Seguradoras › Ramos") volta a qualquer nível.
 * Quem decide de verdade é o backend (exigirPermissao em cada rota da API);
 * aqui o filtro só evita mostrar o que daria "acesso negado".
 */
export function ModalConfiguracoes({ aberto, aoFechar, telasVisiveis }: { aberto: boolean; aoFechar: () => void; telasVisiveis: string[] }): React.JSX.Element {
  const [cardAtivo, setCardAtivo] = useState<string | null>(null);
  const [opcaoAtiva, setOpcaoAtiva] = useState<string | null>(null);
  const refTitulo = useRef<HTMLHeadingElement>(null);

  const cards = cardsVisiveis(telasVisiveis);
  const card = cards.find((c) => c.chave === cardAtivo) ?? null;
  const opcao = card?.opcoes.find((o) => o.chave === opcaoAtiva) ?? null;

  // Ao trocar de nível, o foco vai para o título do nível (quem usa teclado
  // ou leitor de tela fica sabendo onde está, em vez de perder o foco no botão que sumiu).
  useEffect(() => {
    if (cardAtivo) refTitulo.current?.focus();
  }, [cardAtivo, opcaoAtiva]);

  function fechar(): void {
    // Reabrir começa sempre pelos cards.
    setCardAtivo(null);
    setOpcaoAtiva(null);
    aoFechar();
  }

  function irPara(cardChave: string | null, opcaoChave: string | null = null): void {
    setCardAtivo(cardChave);
    setOpcaoAtiva(opcaoChave);
  }

  return (
    <Modal aberto={aberto} aoFechar={fechar} titulo="Configurações" descricao="Escolha um assunto para ver as opções" tamanho="largo" alturaFixa>
      <div className="config-cards">
        {/* Trilha: só aparece dentro de um card. */}
        {card && (
          <nav className="config-cards__trilha" aria-label="Você está em">
            <button type="button" className="config-cards__voltar" onClick={() => irPara(null)}>
              Configurações
            </button>
            <span aria-hidden="true">›</span>
            {opcao ? (
              <>
                <button type="button" className="config-cards__voltar" onClick={() => irPara(card.chave)}>
                  {card.rotulo}
                </button>
                <span aria-hidden="true">›</span>
                <span aria-current="page">{opcao.rotulo}</span>
              </>
            ) : (
              <span aria-current="page">{card.rotulo}</span>
            )}
          </nav>
        )}

        {/* Nível 1: cards */}
        {!card &&
          (cards.length === 0 ? (
            <p className="texto-discreto">Seu perfil não tem acesso a nenhuma configuração.</p>
          ) : (
            <ul className="config-cards__grade" role="list">
              {cards.map((c) => (
                <li key={c.chave}>
                  <button type="button" className="config-card" onClick={() => irPara(c.chave)}>
                    <span className="config-card__icone" aria-hidden="true">
                      <Icone nome={c.icone} tamanho={18} />
                    </span>
                    <strong className="config-card__titulo">{c.rotulo}</strong>
                    <span className="config-card__descricao">{c.descricao}</span>
                    <span className="config-card__rodape">
                      {c.opcoes.length} {c.opcoes.length === 1 ? 'opção' : 'opções'}
                      <Icone nome="seta" tamanho={14} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ))}

        {/* Nível 2: opções do card */}
        {card && !opcao && (
          <>
            <h3 className="config-cards__titulo" ref={refTitulo} tabIndex={-1}>
              {card.rotulo}
            </h3>
            <ul className="config-cards__grade" role="list">
              {card.opcoes.map((o) => (
                <li key={o.chave}>
                  <button type="button" className="config-card config-card--opcao" onClick={() => irPara(card.chave, o.chave)}>
                    <span className="config-card__icone" aria-hidden="true">
                      <Icone nome={o.icone} tamanho={16} />
                    </span>
                    <strong className="config-card__titulo">{o.rotulo}</strong>
                    <span className="config-card__descricao">{o.descricao}</span>
                    {!o.disponivel && <span className="config__badge">em breve</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {/* Nível 3: painel da opção (cadastro genérico ou painel próprio). */}
        {opcao && (
          <>
            <h3 className="visualmente-oculto" ref={refTitulo} tabIndex={-1}>
              {opcao.rotulo}
            </h3>
            {opcao.disponivel && (typeof opcao.painel === 'string' ? <PainelCadastro key={opcao.painel} recurso={opcao.painel} /> : opcao.painel())}
            {!opcao.disponivel && (
              <div className="vazio vazio--compacto">
                <span className="vazio__icone" aria-hidden="true">
                  <Icone nome={opcao.icone} tamanho={24} />
                </span>
                <h3>{opcao.rotulo}</h3>
                <p className="texto-discreto">
                  {/* Não dobra a pontuação quando a descrição já termina em "." ou "..." */}
                  {/[.!?…]$/.test(opcao.descricao) ? opcao.descricao : `${opcao.descricao}.`} Ainda não implementado.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
