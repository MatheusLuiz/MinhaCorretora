/**
 * Conjunto de ícones em SVG inline.
 *
 * Inline, e não uma biblioteca de ícones: são 14 traçados, e qualquer pacote
 * traria centenas junto — mais peso no bundle do que o painel inteiro. Todos
 * herdam `currentColor` e usam o mesmo grid de 24px com traço de 1.75, senão
 * uns aparecem mais "pesados" que os outros na mesma coluna da sidebar.
 *
 * `aria-hidden` é o padrão: na sidebar o ícone sempre acompanha um rótulo de
 * texto (visível quando expandida, em `aria-label` quando recolhida), então
 * anunciá-lo separadamente só duplicaria a leitura.
 */

export type NomeIcone =
  | 'painel'
  | 'dashboards'
  | 'producao'
  | 'comissoes'
  | 'sinistralidade'
  | 'renovacoes'
  | 'carteira'
  | 'clientes'
  | 'apolices'
  | 'sinistros'
  | 'integracao'
  | 'sair'
  | 'configuracoes'
  | 'seta'
  | 'fixar'
  | 'email'
  | 'inicio'
  | 'cotacoes'
  | 'seguradoras'
  | 'cadastros'
  | 'perfis'
  | 'auditoria'
  | 'novo-cliente'
  | 'buscar'
  | 'identificacao'
  | 'telefone'
  | 'endereco'
  | 'atendimento'
  | 'percentual';

interface Props {
  nome: NomeIcone;
  /** Tamanho em px. 20 na sidebar, 16 em uso inline. */
  tamanho?: number;
  className?: string;
}

const TRACADOS: Record<NomeIcone, React.JSX.Element> = {
  // Porcentagem — dashboard de Comissões (usuário, 08/12/2026)
  percentual: (
    <>
      <path d="M19 5L5 19" />
      <circle cx="7" cy="7" r="2.5" />
      <circle cx="17" cy="17" r="2.5" />
    </>
  ),
  // Grade 2x2 — visão geral
  painel: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  // Barras — grupo de dashboards
  dashboards: (
    <>
      <path d="M3 20h18" />
      <rect x="5" y="11" width="4" height="9" rx="1" />
      <rect x="10" y="6" width="4" height="14" rx="1" />
      <rect x="15" y="14" width="4" height="6" rx="1" />
    </>
  ),
  // Linha ascendente — produção
  producao: (
    <>
      <path d="M3 17l5.5-5.5 3.5 3.5L21 6" />
      <path d="M15 6h6v6" />
    </>
  ),
  // Cifrão em círculo — comissões
  comissoes: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6.5v11" />
      <path d="M14.8 9.4a2.8 2.8 0 0 0-2.8-1.6c-1.6 0-2.8.9-2.8 2.2 0 2.9 5.6 1.6 5.6 4.4 0 1.3-1.2 2.2-2.8 2.2a2.8 2.8 0 0 1-2.8-1.6" />
    </>
  ),
  // Triângulo de alerta — sinistralidade
  sinistralidade: (
    <>
      <path d="M12 3.8 21 19.2H3L12 3.8z" />
      <path d="M12 10v4" />
      <path d="M12 17.2h.01" />
    </>
  ),
  // Setas circulares — renovações
  renovacoes: (
    <>
      <path d="M20.5 11a8.5 8.5 0 0 0-14.8-4.4L3 9.5" />
      <path d="M3.5 13a8.5 8.5 0 0 0 14.8 4.4L21 14.5" />
      <path d="M3 4.5v5h5" />
      <path d="M21 19.5v-5h-5" />
    </>
  ),
  // Setor de pizza — carteira
  carteira: (
    <>
      <path d="M12 3a9 9 0 1 0 9 9h-9V3z" />
      <path d="M15.5 3.8A9 9 0 0 1 20.2 8.5h-4.7V3.8z" />
    </>
  ),
  // Pessoas — clientes
  clientes: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.8a3.5 3.5 0 0 1 0 6.4" />
      <path d="M17.5 14.2A6.5 6.5 0 0 1 21.5 20" />
    </>
  ),
  // Documento — apólices
  apolices: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" />
      <path d="M14 3v5h5" />
      <path d="M8.5 13h7" />
      <path d="M8.5 16.5h4.5" />
    </>
  ),
  // Escudo com barra — sinistros
  sinistros: (
    <>
      <path d="M12 3 5 6v5.5c0 4.3 2.9 8.2 7 9.5 4.1-1.3 7-5.2 7-9.5V6l-7-3z" />
      <path d="M12 9v3.5" />
      <path d="M12 15.5h.01" />
    </>
  ),
  // Tomada — integração
  integracao: (
    <>
      <path d="M9 3v5" />
      <path d="M15 3v5" />
      <path d="M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6V8z" />
      <path d="M12 17v4" />
    </>
  ),
  sair: (
    <>
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
      <path d="M10 8l-4 4 4 4" />
      <path d="M6 12h10" />
    </>
  ),
  // Engrenagem — configurações
  configuracoes: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .32 1.77l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-1 1.47V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1.05-1.46 1.6 1.6 0 0 0-1.77.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.46-1.05 1.6 1.6 0 0 0-.32-1.77l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.77.32H9a1.6 1.6 0 0 0 1-1.47V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.47 1.6 1.6 0 0 0 1.77-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.77V9a1.6 1.6 0 0 0 1.47 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
    </>
  ),
  seta: <path d="M9 5l7 7-7 7" />,
  fixar: (
    <>
      <path d="M12 16v5" />
      <path d="M8.5 3h7l-1 6 3 3.5H6.5l3-3.5-1-6z" />
    </>
  ),
  // Envelope — e-mail de disparo
  email: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 6.5l8.5 6.5 8.5-6.5" />
    </>
  ),
  // Casa — início
  inicio: (
    <>
      <path d="M3.5 10.5 12 3.5l8.5 7" />
      <path d="M5.5 9v10.5h13V9" />
      <path d="M10 19.5v-5h4v5" />
    </>
  ),
  // Prancheta com balança de valores — cotações
  cotacoes: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1" />
      <path d="M8.5 10h7" />
      <path d="M8.5 13.5h7" />
      <path d="M8.5 17h4" />
    </>
  ),
  // Prédio — seguradoras
  seguradoras: (
    <>
      <path d="M3 21h18" />
      <path d="M4.5 9.5 12 4l7.5 5.5" />
      <path d="M6.5 10v8.5" />
      <path d="M10 10v8.5" />
      <path d="M14 10v8.5" />
      <path d="M17.5 10v8.5" />
    </>
  ),
  // Pastas empilhadas — cadastros
  cadastros: (
    <>
      <path d="M3 7.5V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-7l-2-2.5H5a2 2 0 0 0-2 2z" />
    </>
  ),
  // Escudo com check — perfis e permissões
  perfis: (
    <>
      <path d="M12 3 5 6v5.5c0 4.3 2.9 8.2 7 9.5 4.1-1.3 7-5.2 7-9.5V6l-7-3z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  // Pessoa com "+" — novo cliente
  'novo-cliente': (
    <>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20a6.5 6.5 0 0 1 11.2-4.5" />
      <path d="M18 14v6" />
      <path d="M15 17h6" />
    </>
  ),
  // Lupa — buscar
  buscar: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </>
  ),
  // Lupa sobre lista — auditoria
  auditoria: (
    <>
      <path d="M4 6h10" />
      <path d="M4 10.5h7" />
      <path d="M4 15h5" />
      <circle cx="16" cy="15" r="3.5" />
      <path d="M18.6 17.6 21 20" />
    </>
  ),
  // Crachá — identificação (abas da ficha do cliente, 25/11/2026)
  identificacao: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="11" r="2.25" />
      <path d="M5.75 16a3.25 3.25 0 0 1 6.5 0" />
      <path d="M14.5 10h3.5" />
      <path d="M14.5 13.5h3.5" />
    </>
  ),
  // Telefone — contato
  telefone: <path d="M5 4h3.5l1.75 4.5-2.25 1.4a11 11 0 0 0 6.1 6.1l1.4-2.25L20 15.5V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  // Marcador de mapa — endereço
  endereco: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.25" />
    </>
  ),
  // Balão de conversa — atendimento
  atendimento: (
    <>
      <path d="M20 12a7.5 7.5 0 0 1-10.9 6.7L4 20l1.3-4.6A7.5 7.5 0 1 1 20 12z" />
      <path d="M9 11h.01" />
      <path d="M12.5 11h.01" />
      <path d="M16 11h.01" />
    </>
  ),
};

export function Icone({ nome, tamanho = 20, className }: Props): React.JSX.Element {
  return (
    <svg
      className={className}
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRACADOS[nome]}
    </svg>
  );
}
