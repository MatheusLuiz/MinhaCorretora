'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { Icone, type NomeIcone } from '@/components/Icone';
import { cardsVisiveis, ModalConfiguracoes } from '@/components/configuracoes/ModalConfiguracoes';
import { ModalCliente } from '@/components/clientes/ModalCliente';
import { ModalNovoAtendimento } from '@/components/atendimentos/ModalNovoAtendimento';
import { CATALOGO_ATALHOS } from '@/lib/atalhos';
import { api } from '@/lib/api-cliente';

/**
 * Navegação lateral que expande ao passar o mouse (modelo do projeto antigo).
 *
 * 1. HOVER NÃO É O ÚNICO GATILHO: também expande com `:focus-within` (teclado)
 *    e tem botão de fixar. Em toque (sem hover) o CSS a deixa sempre larga.
 * 2. ATRASO AO RECOLHER (~220 ms): cobre a saída acidental do mouse pela borda.
 *    Expandir é imediato.
 * 3. GRUPO CONTINUA SENDO TOGGLE: quem fixou a barra pode fechar o grupo.
 *
 * O que aparece vem das permissões do banco (acesso.tela): cada item aponta
 * para o `codigo` de uma tela e só aparece se o perfil puder VISUALIZÁ-LA.
 * Grupo que fica sem nenhum filho visível some inteiro.
 */

const MS_PARA_RECOLHER = 220;

interface ItemSimples {
  tipo: 'item';
  rotulo: string;
  para: string;
  icone: NomeIcone;
  /** Código da tela em acesso.tela. Ausente = visível para todo usuário logado. */
  tela?: string;
  /** Ação exigida nessa tela (padrão: visualizar). Ex.: "Novo cliente" exige incluir. */
  acao?: 'visualizar' | 'incluir';
  /** Abre uma modal em vez de navegar (`para` vira só a chave do item). */
  modal?: ModalMenu;
}

type ModalMenu = 'novo-cliente' | 'novo-atendimento';

/** Permissão de uma tela para o usuário logado (vem de /api/permissoes/minhas). */
export interface PermissaoMenu {
  codigo: string;
  visualizar: boolean;
  incluir: boolean;
}

interface Grupo {
  tipo: 'grupo';
  rotulo: string;
  icone: NomeIcone;
  filhos: Entrada[];
}

type Entrada = ItemSimples | Grupo;

/**
 * Menu (usuário, 06/11/2026): Início, Dashboard (grupo: Clientes), Clientes (Cotações,
 * Novo cliente, Buscar cliente), Financeiro, Administrativo (13/11/2026) — e Configurações no rodapé.
 * Telas novas entram aqui conforme forem construídas (e em acesso.tela).
 * Apólices saiu do menu por enquanto (vai para os "Produtos" da ficha do cliente).
 */
const NAVEGACAO: Entrada[] = [
  { tipo: 'item', rotulo: 'Início', para: '/', icone: 'inicio' },
  // Dashboard é grupo (usuário, 09/11/2026): um item (e uma permissão) por dashboard (07/12/2026).
  {
    tipo: 'grupo',
    rotulo: 'Dashboard',
    icone: 'dashboards',
    filhos: [
      { tipo: 'item', rotulo: 'Produção', para: '/dashboard/producao', icone: 'producao', tela: 'dashboard_producao' },
      // Projeção de renovação do ciclo dez→nov (usuário, 12/11/2026)
      { tipo: 'item', rotulo: 'Projeção', para: '/dashboard/projecao', icone: 'renovacoes', tela: 'dashboard_projecao' },
      // Ciclo contra o ciclo anterior (usuário, 12/11/2026, desenho do chefe)
      { tipo: 'item', rotulo: 'Comissões', para: '/dashboard/comparativo', icone: 'percentual', tela: 'dashboard_comparativo' },
      // Vendas de carros das lojas × seguros (usuário, 11/11/2026)
      // Comissão dos extratos que não casou com apólice do sistema (usuário, 03/12/2026)
      { tipo: 'item', rotulo: 'Comissão sem vínculo', para: '/dashboard/sem-vinculo', icone: 'dashboards', tela: 'dashboard_sem_vinculo' },
    ],
  },
  {
    tipo: 'grupo',
    rotulo: 'Clientes',
    icone: 'clientes',
    filhos: [
      { tipo: 'item', rotulo: 'Cotações', para: '/cotacoes', icone: 'cotacoes', tela: 'cotacao' },
      { tipo: 'item', rotulo: 'Novo cliente', para: '#novo-cliente', icone: 'novo-cliente', tela: 'pessoa', acao: 'incluir', modal: 'novo-cliente' },
      { tipo: 'item', rotulo: 'Buscar cliente', para: '/clientes', icone: 'buscar', tela: 'pessoa' },
    ],
  },
  // Atendimentos (usuário, 13/11/2026: "uma opção para listar atendimentos e outra para criar atendimento"):
  // a lista também abre atendimento e sinistro; só com produto ativo no cliente.
  {
    tipo: 'grupo',
    rotulo: 'Atendimentos',
    icone: 'sinistros',
    filhos: [
      { tipo: 'item', rotulo: 'Listar atendimentos', para: '/atendimentos', icone: 'buscar', tela: 'atendimento' },
      {
        tipo: 'item',
        rotulo: 'Novo atendimento',
        para: '#novo-atendimento',
        icone: 'novo-cliente',
        tela: 'atendimento',
        acao: 'incluir',
        modal: 'novo-atendimento',
      },
    ],
  },
  // Financeiro é grupo (usuário, 13/11/2026: "não tem que ter uma opção de parcelas pendentes dentro,
  // justamente para que caso eu tenha outras opções de financeiro eu coloque"): uma tela por opção.
  {
    tipo: 'grupo',
    rotulo: 'Financeiro',
    icone: 'comissoes',
    filhos: [
      { tipo: 'item', rotulo: 'Parcelas pendentes', para: '/financeiro/parcelas-pendentes', icone: 'comissoes', tela: 'parcelas_pendentes' },
      // 1º pagamento das apólices importadas (usuário, 16/11/2026)
      { tipo: 'item', rotulo: 'Pendentes do 1º pagamento', para: '/financeiro/primeiro-pagamento', icone: 'comissoes', tela: 'pendencia_pagamento' },
    ],
  },
  // Relatórios (usuário, 13/11/2026: "crie uma opção de relatórios, ali dentro deve ter clientes, comissão,
  // pendências administrativas"): uma tela (e permissão) por relatório.
  {
    tipo: 'grupo',
    rotulo: 'Relatórios',
    icone: 'apolices',
    filhos: [
      { tipo: 'item', rotulo: 'Clientes', para: '/relatorios/clientes', icone: 'clientes', tela: 'relatorio_clientes' },
      { tipo: 'item', rotulo: 'Comissão', para: '/relatorios/comissao', icone: 'comissoes', tela: 'relatorio_comissao' },
      // Pendências administrativas: saiu do menu (usuário, 01/12/2026: "pode acabar com a opção"). Só
      // escondida: a tela /relatorios/pendencias, a permissão e os dados continuam (as pendências
      // seguem em Administrativo › Pendências de importação).
      // { tipo: 'item', rotulo: 'Pendências administrativas', para: '/relatorios/pendencias', icone: 'integracao', tela: 'relatorio_pendencias' },
    ],
  },
  // Administrativo (usuário, 13/11/2026: "crie na sidebar a opção de administrativo. e ali coloque o novo
  // kanban que criou. e as opções de importação de arquivos"): saíram de Clientes e de Configurações
  // (os Modelos de importação continuam em Configurações › Importação).
  {
    tipo: 'grupo',
    rotulo: 'Administrativo',
    icone: 'cadastros',
    filhos: [
      // Teleport e Porto Atendimento não abrem cotação: viram pendência do administrativo (13/11/2026)
      { tipo: 'item', rotulo: 'Pendências de importação', para: '/administrativo/pendencias', icone: 'integracao', tela: 'importacao_pendente' },
      // Documento a enviar ou vistoria do carro (usuário, 16/11/2026)
      { tipo: 'item', rotulo: 'Pendências documentais', para: '/administrativo/pendencias-documentais', icone: 'integracao', tela: 'pendencia_documento' },
      { tipo: 'item', rotulo: 'Importar dados', para: '/administrativo/importacao', icone: 'producao', tela: 'importacao' },
    ],
  },
  // Cadastros de apoio (seguradoras, ramos, status, grupos, endereços),
  // acessos, integrações e sistema NÃO ficam aqui: estão nos cards do botão
  // Configurações do rodapé (ver ModalConfiguracoes).
];

/** Estrela do item (atalho do Início): marcado e a ação de alternar. Null = tela sem estrela. */
type Estrela = { marcado: boolean; alternar: () => void } | null;

export function Sidebar({ permissoes, atalhos }: { permissoes: PermissaoMenu[]; atalhos: string[] }): React.JSX.Element {
  const telasVisiveis = permissoes.filter((p) => p.visualizar).map((p) => p.codigo);
  const pathname = usePathname();
  const router = useRouter();
  const idNav = useId();

  const [sobreposta, setSobreposta] = useState(false);
  const [fixada, setFixada] = useState(false);
  const [configAberto, setConfigAberto] = useState(false);
  const [modalAberta, setModalAberta] = useState<ModalMenu | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Atalhos do Início marcados com estrela (09/12/2026): muda na hora e grava no banco; o Início recarrega.
  const [marcados, setMarcados] = useState<string[]>(atalhos);
  const estrelaDe = (item: ItemSimples): Estrela => {
    if (item.modal || !CATALOGO_ATALHOS[item.para]) return null;
    const marcado = marcados.includes(item.para);
    return {
      marcado,
      alternar: () => {
        setMarcados((m) => (marcado ? m.filter((x) => x !== item.para) : [...m, item.para]));
        api<{ atalhos: string[] }>('/api/preferencias/atalhos', { metodo: 'PUT', corpo: { para: item.para, marcado: !marcado } })
          .then((r) => {
            setMarcados(r.atalhos);
            if (pathname === '/') router.refresh();
          })
          .catch(() => setMarcados(atalhos));
      },
    };
  };

  const expandida = fixada || sobreposta;

  /** Grupos abertos, pelo CAMINHO ("Cadastros"). O ramo da rota atual começa aberto. */
  const [abertos, setAbertos] = useState<Set<string>>(() => {
    const inicial = new Set<string>();
    const abrirRamo = (entradas: Entrada[], prefixo: string): void => {
      for (const e of entradas) {
        if (e.tipo !== 'grupo') continue;
        const caminho = `${prefixo}${e.rotulo}`;
        if (contemRota(e, pathname)) inicial.add(caminho);
        abrirRamo(e.filhos, `${caminho}/`);
      }
    };
    abrirRamo(NAVEGACAO, '');
    return inicial;
  });

  const cancelarRecolhimento = useCallback(() => {
    if (temporizador.current !== null) {
      clearTimeout(temporizador.current);
      temporizador.current = null;
    }
  }, []);

  const aoEntrar = useCallback(() => {
    cancelarRecolhimento();
    setSobreposta(true);
  }, [cancelarRecolhimento]);

  const aoSair = useCallback(() => {
    cancelarRecolhimento();
    temporizador.current = setTimeout(() => setSobreposta(false), MS_PARA_RECOLHER);
  }, [cancelarRecolhimento]);

  useEffect(() => cancelarRecolhimento, [cancelarRecolhimento]);

  function alternarGrupo(caminho: string): void {
    setAbertos((anterior) => {
      const proximo = new Set(anterior);
      if (proximo.has(caminho)) proximo.delete(caminho);
      else proximo.add(caminho);
      return proximo;
    });
  }

  const podeVer = (item: ItemSimples): boolean => {
    if (!item.tela) return true;
    const p = permissoes.find((x) => x.codigo === item.tela);
    return !!p && (item.acao === 'incluir' ? p.incluir : p.visualizar);
  };

  const filtrar = (entradas: Entrada[]): Entrada[] =>
    entradas.flatMap<Entrada>((entrada) => {
      if (entrada.tipo === 'item') return podeVer(entrada) ? [entrada] : [];
      const filhos = filtrar(entrada.filhos);
      return filhos.length > 0 ? [{ ...entrada, filhos }] : [];
    });
  const visiveis = filtrar(NAVEGACAO);
  const temConfiguracao = cardsVisiveis(telasVisiveis).length > 0;

  return (
    <>
      <nav
        className={`sidebar${expandida ? ' sidebar--expandida' : ''}${fixada ? ' sidebar--fixada' : ''}`}
        onMouseEnter={aoEntrar}
        onMouseLeave={aoSair}
        aria-label="Navegação principal"
      >
        <div className="sidebar__topo">
          {/* Duas imagens: a marca é legível a 36 px; o logo completo vira borrão nesse tamanho. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- PNGs pequenos, mesmo comportamento do modelo */}
          <img className="sidebar__marca" src="/marca-minhacorretora.png" alt="" width={36} height={36} />
          {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
          <img className="sidebar__logo" src="/logo-minhacorretora.png" alt="MinhaCorretora" width={140} height={40} />

          <button
            type="button"
            className="sidebar__fixar"
            onClick={() => setFixada((v) => !v)}
            aria-pressed={fixada}
            title={fixada ? 'Desafixar a barra' : 'Manter a barra aberta'}
          >
            <Icone nome="fixar" tamanho={16} />
            <span className="visualmente-oculto">{fixada ? 'Desafixar a barra lateral' : 'Manter a barra lateral aberta'}</span>
          </button>
        </div>

        <ul className="sidebar__lista" id={idNav}>
          {visiveis.map((entrada) =>
            entrada.tipo === 'item' ? (
              <li key={entrada.para}>
                <ItemLink item={entrada} expandida={expandida} ativo={pathname === entrada.para} aoAbrirModal={setModalAberta} estrela={estrelaDe(entrada)} />
              </li>
            ) : (
              <li key={entrada.rotulo}>
                <GrupoSanfona
                  grupo={entrada}
                  caminho={entrada.rotulo}
                  expandida={expandida}
                  abertos={abertos}
                  aoAlternar={alternarGrupo}
                  pathname={pathname}
                  aoAbrirModal={setModalAberta}
                  estrelaDe={estrelaDe}
                />
              </li>
            ),
          )}
        </ul>

        <div className="sidebar__rodape">
          {/*
          Configurações abre modal, não navega: ajustar um acesso é tarefa
          lateral, e o usuário volta para a tela em que estava sem perder
          rolagem nem filtros. O botão só aparece se o perfil vê ao menos uma
          seção — senão a pessoa abriria um modal vazio.
        */}
          {temConfiguracao && (
            <button
              type="button"
              className="sidebar__link"
              onClick={() => setConfigAberto(true)}
              title={expandida ? undefined : 'Configurações'}
              aria-label={expandida ? undefined : 'Configurações'}
              aria-haspopup="dialog"
            >
              <span className="sidebar__icone">
                <Icone nome="configuracoes" />
              </span>
              <span className="sidebar__rotulo">Configurações</span>
            </button>
          )}
        </div>
      </nav>

      <ModalCliente aberto={modalAberta === 'novo-cliente'} aoFechar={() => setModalAberta(null)} />
      {/* Novo atendimento em modal (usuário, 13/11/2026); ao abrir, vai para a lista com o detalhe. */}
      <ModalNovoAtendimento
        aberto={modalAberta === 'novo-atendimento'}
        aoFechar={() => setModalAberta(null)}
        aoCriar={(a) => {
          setModalAberta(null);
          router.push(`/atendimentos?abrir=${a.id}`);
        }}
      />
      <ModalConfiguracoes aberto={configAberto} aoFechar={() => setConfigAberto(false)} telasVisiveis={telasVisiveis} />
    </>
  );
}

function ItemLink({
  item,
  expandida,
  ativo,
  filho = false,
  aoAbrirModal,
  estrela = null,
}: {
  item: ItemSimples;
  expandida: boolean;
  ativo: boolean;
  filho?: boolean;
  aoAbrirModal: (m: ModalMenu) => void;
  estrela?: Estrela;
}): React.JSX.Element {
  if (item.modal) {
    const modal = item.modal;
    return (
      <button
        type="button"
        className={`sidebar__link${filho ? ' sidebar__link--filho' : ''}`}
        onClick={() => aoAbrirModal(modal)}
        aria-haspopup="dialog"
        title={expandida ? undefined : item.rotulo}
        aria-label={expandida ? undefined : item.rotulo}
      >
        <span className="sidebar__icone">
          <Icone nome={item.icone} tamanho={filho ? 18 : 20} />
        </span>
        <span className="sidebar__rotulo">{item.rotulo}</span>
      </button>
    );
  }
  const link = (
    <Link
      href={item.para}
      className={`sidebar__link${filho ? ' sidebar__link--filho' : ''}${ativo ? ' sidebar__link--ativo' : ''}`}
      aria-current={ativo ? 'page' : undefined}
      // Recolhida, o rótulo some: title devolve a dica ao mouse e aria-label o nome ao leitor de tela.
      title={expandida ? undefined : item.rotulo}
      aria-label={expandida ? undefined : item.rotulo}
    >
      <span className="sidebar__icone">
        <Icone nome={item.icone} tamanho={filho ? 18 : 20} />
      </span>
      <span className="sidebar__rotulo">{item.rotulo}</span>
    </Link>
  );
  // Estrela só com a barra aberta (recolhida não há espaço); botão ao lado do link, não dentro dele.
  if (!estrela || !expandida) return link;
  return (
    <div className="sidebar__com-estrela">
      {link}
      <button
        type="button"
        className={`sidebar__estrela${estrela.marcado ? ' sidebar__estrela--marcada' : ''}`}
        onClick={estrela.alternar}
        aria-pressed={estrela.marcado}
        title={estrela.marcado ? 'Tirar dos atalhos do Início' : 'Pôr nos atalhos do Início'}
      >
        <span aria-hidden="true">{estrela.marcado ? '★' : '☆'}</span>
        <span className="visualmente-oculto">
          {estrela.marcado ? `Tirar ${item.rotulo} dos atalhos do Início` : `Pôr ${item.rotulo} nos atalhos do Início`}
        </span>
      </button>
    </div>
  );
}

/** O grupo tem, em qualquer nível abaixo dele, o item da rota `rota`. */
function contemRota(grupo: Grupo, rota: string): boolean {
  return grupo.filhos.some((f) => (f.tipo === 'item' ? f.para === rota : contemRota(f, rota)));
}

function GrupoSanfona({
  grupo,
  caminho,
  expandida,
  abertos,
  aoAlternar,
  pathname,
  aoAbrirModal,
  estrelaDe,
  filho = false,
}: {
  grupo: Grupo;
  caminho: string;
  expandida: boolean;
  abertos: Set<string>;
  aoAlternar: (caminho: string) => void;
  pathname: string;
  aoAbrirModal: (m: ModalMenu) => void;
  estrelaDe: (item: ItemSimples) => Estrela;
  filho?: boolean;
}): React.JSX.Element {
  const idSubmenu = useId();
  const contemRotaAtual = contemRota(grupo, pathname);

  // Recolhida, o submenu nunca aparece empilhado (seriam ícones sem rótulo).
  const mostrarFilhos = expandida && abertos.has(caminho);

  return (
    <>
      <button
        type="button"
        className={`sidebar__link sidebar__grupo${filho ? ' sidebar__link--filho' : ''}${contemRotaAtual ? ' sidebar__link--ramo-ativo' : ''}`}
        onClick={() => aoAlternar(caminho)}
        aria-expanded={mostrarFilhos}
        aria-controls={idSubmenu}
        title={expandida ? undefined : grupo.rotulo}
        aria-label={expandida ? undefined : grupo.rotulo}
      >
        <span className="sidebar__icone">
          <Icone nome={grupo.icone} tamanho={filho ? 18 : 20} />
        </span>
        <span className="sidebar__rotulo">{grupo.rotulo}</span>
        <span className={`sidebar__seta${mostrarFilhos ? ' sidebar__seta--aberta' : ''}`}>
          <Icone nome="seta" tamanho={14} />
        </span>
      </button>

      <ul id={idSubmenu} className={`sidebar__submenu${mostrarFilhos ? ' sidebar__submenu--aberto' : ''}`} hidden={!mostrarFilhos}>
        {grupo.filhos.map((f) =>
          f.tipo === 'item' ? (
            <li key={f.para}>
              <ItemLink item={f} expandida={expandida} ativo={pathname === f.para} filho aoAbrirModal={aoAbrirModal} estrela={estrelaDe(f)} />
            </li>
          ) : (
            <li key={f.rotulo}>
              <GrupoSanfona
                grupo={f}
                caminho={`${caminho}/${f.rotulo}`}
                expandida={expandida}
                abertos={abertos}
                aoAlternar={aoAlternar}
                pathname={pathname}
                aoAbrirModal={aoAbrirModal}
                estrelaDe={estrelaDe}
                filho
              />
            </li>
          ),
        )}
      </ul>
    </>
  );
}
