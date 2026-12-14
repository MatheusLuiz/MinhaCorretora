/**
 * Cadastros de apoio (modal Configurações) — UMA definição por cadastro.
 *
 * O motor genérico (rotas.ts) usa esta definição para listar, criar,
 * editar, desabilitar e excluir; o frontend recebe os campos por
 * GET /api/cadastros/:recurso/definicao e monta tabela e formulário.
 * Cadastro novo = acrescentar aqui + a tela em acesso.tela (migration).
 *
 * A permissão é a da `tela` (acesso.tela.codigo):
 *   ver = visualizar · criar = incluir · editar/desabilitar = editar · excluir = excluir
 */

export type TipoCampo =
  'texto' | 'texto_longo' | 'numero' | 'booleano' | 'selecao' | 'multisselecao' | 'referencia' | 'cnpj' | 'cpf' | 'cep' | 'url' | 'data' | 'detalhe_ligacao';

/** Coluna de um campo detalhe_ligacao (gravada na própria linha da tabela de ligação). */
export interface ColunaDetalhe {
  nome: string;
  rotulo: string;
  tipo: 'percentual' | 'booleano' | 'referencia';
  /** percentual: valor máximo (padrão 100) */
  maximo?: number;
  /** booleano: só pode ser marcado com esta coluna preenchida (ex.: "fixa" exige a comissão padrão) */
  exige?: string;
  /** referencia: cadastro de onde vêm as opções (GET /api/cadastros/:recurso/opcoes) */
  referencia?: { recurso: string };
  ajuda?: string;
}

export interface Opcao {
  valor: string | number;
  rotulo: string;
}

export interface Campo {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  /** texto: tamanho máximo */
  max?: number;
  /** numero: limites */
  minimo?: number;
  maximo?: number;
  /** texto: converte para MAIÚSCULAS */
  maiusculas?: boolean;
  /** texto: converte para minúsculas */
  minusculas?: boolean;
  /** selecao / multisselecao */
  opcoes?: Opcao[];
  /** referencia: outro recurso desta lista; a relação Prisma e o campo exibido na tabela */
  referencia?: { recurso: string; relacao: string; exibir: string };
  /** aparece como coluna na tabela */
  listar?: boolean;
  /** texto de ajuda abaixo do campo */
  ajuda?: string;
  /** valor inicial no formulário de criação */
  padrao?: string | number | boolean | (string | number)[];
  /**
   * Consulta automática ao digitar (só com a variável "Consulta de CEP por API" ligada):
   *  - ibge_municipio: código IBGE -> preenche nome e estado (e o Salvar só libera depois)
   *  - cep: CEP -> preenche tipo, nome, bairro e município
   */
  consulta?: 'ibge_municipio' | 'cep';
  /** preenchido pela consulta; não editável à mão */
  travado?: boolean;
  /**
   * multisselecao gravada numa tabela de ligação (N:N), ex.: ramos da seguradora.
   * As opções vêm dos ativos de `alvoModelo`; o valor é a lista de ids.
   */
  ligacao?: { relacao: string; modelo: string; dono: string; alvo: string; alvoRelacao: string; alvoModelo: string; exibir: string };
  /**
   * selecao com as opções vindas de uma tabela (todas as linhas de `modelo`, valor = `valor`, rótulo = `rotulo`),
   * somadas às `opcoes` fixas. Ex.: sistema do modelo de importação (Quiver, Teleport e uma por seguradora).
   */
  opcoesDoBanco?: { modelo: string; valor: string; rotulo: string; ordenarPor?: Record<string, unknown>[] };
  /**
   * detalhe_ligacao: colunas extras de cada linha da ligação de outro campo (ex.: comissão de cada
   * ramo que a seguradora opera, em seguradora_ramo). Uma linha por item marcado em `campoLigacao`.
   * Valor: [{ id do alvo, coluna: valor, ... }].
   */
  detalhe?: { campoLigacao: string; colunas: ColunaDetalhe[] };
}

export interface Recurso {
  chave: string;
  /** código em acesso.tela que governa a permissão */
  tela: string;
  /** delegate do Prisma (prisma[modelo]) */
  modelo: string;
  titulo: string;
  singular: string;
  campos: Campo[];
  /** Formulário em abas (nomes dos campos de cada aba). Sem = tudo numa página. */
  abas?: { rotulo: string; campos: string[] }[];
  busca: string[];
  ordenarPor: Record<string, 'asc' | 'desc'>[];
  /** como o registro aparece em listas de seleção (campo referencia de outro cadastro) */
  opcao: { select: Record<string, unknown>; rotulo: (r: Record<string, unknown>) => string };
}

const nome = (rotulo = 'Nome', max = 120): Campo => ({ nome: 'nome', rotulo, tipo: 'texto', obrigatorio: true, max, listar: true });
const descricao: Campo = { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo', max: 500, listar: true };
const opcaoPorNome = { select: { id: true, nome: true }, rotulo: (r: Record<string, unknown>) => String(r.nome) };

export const RECURSOS: Recurso[] = [
  // ───────────── Seguradoras ─────────────
  {
    chave: 'seguradoras',
    tela: 'seguradora',
    modelo: 'seguradora',
    titulo: 'Seguradoras',
    singular: 'seguradora',
    campos: [
      nome('Nome', 150),
      {
        nome: 'cnpj',
        rotulo: 'CNPJ',
        tipo: 'cnpj',
        listar: true,
        ajuda: 'Com ou sem pontuação. CNPJ alfanumérico aceito. Opcional (as importadas do sistema antigo vieram sem).',
      },
      { nome: 'codigo_susep', rotulo: 'Código SUSEP', tipo: 'texto', max: 20, listar: true },
      {
        nome: 'integracao_id',
        rotulo: 'Integração (API)',
        tipo: 'referencia',
        referencia: { recurso: 'integracoes', relacao: 'integracao', exibir: 'nome' },
        listar: true,
        ajuda: 'Opcional: API da seguradora cadastrada em Integrações.',
      },
      {
        nome: 'ramos',
        rotulo: 'Ramos que opera',
        tipo: 'multisselecao',
        listar: true,
        ajuda: 'Só os ramos marcados oferecem esta seguradora na aba Cotação do cliente.',
        ligacao: {
          relacao: 'seguradora_ramo',
          modelo: 'seguradora_ramo',
          dono: 'seguradora_id',
          alvo: 'ramo_id',
          alvoRelacao: 'ramo',
          alvoModelo: 'ramo',
          exibir: 'nome',
        },
      },
      // Não há comissão por seguradora (usuário, 24/11/2026: "essas comissões que está na seguradora
      // não existe"): a comissão é a que o produtor declara na cotação. As colunas comissao_* /
      // agenciamento_* / forma_recebimento_id de seguradora_ramo ficam no banco, sem tela.
    ],
    // Ficha da seguradora em abas, como no sistema antigo (Cadastro / Ramos).
    abas: [
      { rotulo: 'Cadastro', campos: ['nome', 'cnpj', 'codigo_susep', 'integracao_id'] },
      { rotulo: 'Ramos', campos: ['ramos'] },
    ],
    busca: ['nome', 'cnpj', 'codigo_susep'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'ramos',
    tela: 'ramo',
    modelo: 'ramo',
    titulo: 'Ramos',
    singular: 'ramo',
    campos: [
      nome('Nome', 120),
      { nome: 'codigo', rotulo: 'Código', tipo: 'texto', max: 20, listar: true, ajuda: 'Opcional: código do ramo (ex.: SUSEP).' },
      // Usuário, 09/11/2026: cartões (C6, Porto...) não entram na contagem de produção.
      {
        nome: 'conta_producao',
        rotulo: 'Conta na produção',
        tipo: 'booleano',
        listar: true,
        padrao: true,
        ajuda: 'Desmarque para ramos que não entram na contagem de apólices e produção (ex.: cartões C6, Porto).',
      },
      {
        nome: 'dados_veiculo',
        rotulo: 'Pede dados do veículo',
        tipo: 'booleano',
        listar: true,
        padrao: false,
        ajuda: 'A cotação deste ramo ganha a aba Veículo e perfil (placa, chassi, FIPE, pernoite, condutor). Ex.: Auto.',
      },
      descricao,
    ],
    busca: ['nome', 'codigo'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'status-seguro',
    tela: 'status_apolice',
    modelo: 'status_apolice',
    titulo: 'Status de seguro',
    singular: 'status de seguro',
    campos: [
      nome('Nome', 60),
      {
        nome: 'efeito',
        rotulo: 'Efeito',
        tipo: 'selecao',
        obrigatorio: true,
        listar: true,
        padrao: 'pendente',
        opcoes: [
          { valor: 'pendente', rotulo: 'Pendente (ainda não começou)' },
          { valor: 'vigente', rotulo: 'Vigente (em vigor)' },
          { valor: 'encerrada', rotulo: 'Encerrada (cancelada/vencida)' },
        ],
        ajuda: 'O que o status significa para o sistema: é o efeito que decide se a pessoa é Cliente ativo ou Ex-cliente.',
      },
      descricao,
    ],
    busca: ['nome'],
    ordenarPor: [{ id: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'tipos-seguro',
    tela: 'tipo_seguro',
    modelo: 'tipo_seguro',
    titulo: 'Tipos de seguro',
    singular: 'tipo de seguro',
    campos: [
      nome('Nome', 60),
      {
        nome: 'exige_apolice_anterior',
        rotulo: 'É renovação (exige apólice anterior)',
        tipo: 'booleano',
        listar: true,
        padrao: false,
        ajuda: 'Marcado: toda apólice deste tipo precisa informar a apólice que está sendo renovada.',
      },
      descricao,
    ],
    busca: ['nome'],
    ordenarPor: [{ id: 'asc' }],
    opcao: opcaoPorNome,
  },
  // Usuário, 24/11/2026: as opções do Quiver ("Forma de recebimento da comissão") são preenchidas aqui.
  {
    chave: 'formas-recebimento',
    tela: 'forma_recebimento',
    modelo: 'forma_recebimento',
    titulo: 'Formas de recebimento',
    singular: 'forma de recebimento',
    campos: [nome('Nome', 80), descricao],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Clientes ─────────────
  {
    chave: 'status-cliente',
    tela: 'status_cliente',
    modelo: 'status_cliente',
    titulo: 'Status de cliente',
    singular: 'status de cliente',
    // A coluna `regra` (apólice vigente / encerrada) fica no banco, mas NÃO aparece
    // na tela (usuário, 06/11/2026): é definida pelo sistema. Aqui só nome e descrição.
    campos: [nome('Nome', 60), descricao],
    busca: ['nome'],
    ordenarPor: [{ id: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'grupos-cliente',
    tela: 'grupo_cliente',
    modelo: 'grupo_cliente',
    // Grupo de ORIGEM do cliente (usuário, 11/11/2026): Escritório, Loja, Credi, Diretoria 1, Diretoria 2.
    // A tabela continua app.grupo_cliente.
    titulo: 'Grupos de origem',
    singular: 'grupo de origem',
    campos: [
      nome('Nome', 60),
      {
        nome: 'padrao',
        rotulo: 'Grupo padrão',
        tipo: 'booleano',
        listar: true,
        padrao: false,
        ajuda: 'Grupo dado a pessoas novas quando nenhum é escolhido. Marcar aqui desmarca o anterior.',
      },
      descricao,
    ],
    busca: ['nome'],
    ordenarPor: [{ id: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    // GRUPO DE PRODUÇÃO da apólice (calculado: app.fn_grupo_producao). Os 4 da regra (têm código)
    // não se excluem; um grupo novo (ex.: Porto Atendimento) recebe apólice pelo canal ("Conta no
    // grupo" em Canais de venda). A "origem do cliente" saiu daqui (usuário, 11/11/2026: virou o
    // grupo de origem); uso_origem / origem_detalhe ficam no banco, fora da tela.
    chave: 'grupos-producao',
    tela: 'grupo_producao',
    modelo: 'grupo_producao',
    titulo: 'Grupos de produção',
    singular: 'grupo de produção',
    campos: [nome('Nome', 80), { nome: 'observacao', rotulo: 'Observação', tipo: 'texto_longo', max: 500, listar: true }],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    // Canal de venda (usuário, 10/11/2026): substitui o meio do texto "grupo de produção" do Quiver.
    chave: 'canais-venda',
    tela: 'canal_venda',
    modelo: 'canal_venda',
    titulo: 'Canais de venda',
    singular: 'canal de venda',
    campos: [
      nome('Nome', 80),
      descricao,
      {
        nome: 'exige_local',
        rotulo: 'Pede o local',
        tipo: 'selecao',
        listar: true,
        opcoes: [
          { valor: 'loja', rotulo: 'Loja (ex.: Teleport)' },
          { valor: 'pa', rotulo: 'PA da Credi' },
        ],
        ajuda: 'O que a cotação/apólice deste canal informa junto: a loja ou o PA da Credi.',
      },
      {
        nome: 'grupo_producao_id',
        rotulo: 'Conta no grupo',
        tipo: 'referencia',
        referencia: { recurso: 'grupos-producao', relacao: 'grupo_producao', exibir: 'nome' },
        listar: true,
        ajuda: 'Apólice deste canal vai para este grupo de produção (ex.: Credi). Vazio = regra normal (Escritório / Teleport).',
      },
    ],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    // PAs da Credi (usuário, 10/11/2026): o único local que não é loja. Substitui "Unidades de venda"
    // (as unidades do Teleport/Concessionária eram as próprias lojas: duplicação).
    chave: 'pas-credi',
    tela: 'pa_credi',
    modelo: 'pa_credi',
    titulo: 'PAs da Credi',
    singular: 'PA',
    campos: [nome('Nome do PA', 120), descricao],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Atendimento (usuário, 13/11/2026: "assuntos que não conseguimos pré-cadastrar nas configurações") ─────────────
  {
    chave: 'assuntos-atendimento',
    tela: 'assunto_atendimento',
    modelo: 'assunto_atendimento',
    titulo: 'Assuntos de atendimento',
    singular: 'assunto',
    campos: [
      nome('Assunto', 120),
      descricao,
      {
        nome: 'abre_sinistro',
        rotulo: 'Abre sinistro',
        tipo: 'booleano',
        listar: true,
        padrao: false,
        ajuda: 'Ao escolher este assunto, o atendimento já vem com "Abrir sinistro" marcado (ex.: Aviso de sinistro).',
      },
    ],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'tipos-sinistro',
    tela: 'tipo_sinistro',
    modelo: 'tipo_sinistro',
    titulo: 'Tipos de sinistro',
    singular: 'tipo de sinistro',
    campos: [nome('Tipo', 120), descricao],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Importação (usuário, 11/11/2026: "cadastrar os modelos do quiver e teleport") ─────────────
  {
    chave: 'modelos-importacao',
    tela: 'importacao_modelo',
    modelo: 'importacao_modelo',
    titulo: 'Modelos de importação',
    singular: 'modelo',
    campos: [
      nome('Nome do modelo', 120),
      {
        nome: 'sistema',
        rotulo: 'Sistema',
        tipo: 'selecao',
        obrigatorio: true,
        listar: true,
        // Quiver, Teleport e um sistema por seguradora (migration 69, 24/11/2026).
        opcoesDoBanco: {
          modelo: 'importacao_sistema',
          valor: 'codigo',
          rotulo: 'nome',
          ordenarPor: [{ seguradora_id: { sort: 'asc', nulls: 'first' } }, { nome: 'asc' }],
        },
      },
      {
        nome: 'tipo',
        rotulo: 'Tipo',
        tipo: 'selecao',
        obrigatorio: true,
        listar: true,
        padrao: 'producao',
        opcoes: [
          { valor: 'producao', rotulo: 'Produção' },
          { valor: 'comissao', rotulo: 'Comissão' },
        ],
      },
      { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo', max: 1000 },
      {
        nome: 'coluna_chave',
        rotulo: 'Coluna que identifica o relatório',
        tipo: 'texto',
        max: 120,
        listar: true,
        ajuda:
          'Coluna do cabeçalho que só este relatório tem (ex.: "Código do Documento"). Obrigatória na produção; na comissão, preenchida quando chegar o 1º relatório.',
      },
      {
        nome: 'coluna_data',
        rotulo: 'Coluna da data (mês)',
        tipo: 'texto',
        max: 120,
        ajuda: 'Data dd/mm/aaaa que define o mês da importação (ex.: "Início de Vigência"). Obrigatória na produção.',
      },
      {
        nome: 'colunas_obrigatorias',
        rotulo: 'Colunas obrigatórias',
        tipo: 'texto_longo',
        max: 4000,
        ajuda: 'Uma por linha, escritas como no cabeçalho. Falta alguma: o arquivo é recusado.',
      },
      { nome: 'instrucoes', rotulo: 'Como tirar o relatório', tipo: 'texto_longo', max: 2000 },
    ],
    busca: ['nome', 'coluna_chave'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Acessos ─────────────
  {
    chave: 'perfis',
    tela: 'perfil',
    modelo: 'perfil',
    titulo: 'Perfis',
    singular: 'perfil',
    campos: [
      nome('Nome', 60),
      descricao,
      // Usuário, 11/11/2026: o produtor da cotação é o funcionário de quem opera, travado — só perfis
      // como Administrador, Gestão, Supervisor escolhem.
      {
        nome: 'escolhe_produtor',
        rotulo: 'Escolhe o produtor da cotação',
        tipo: 'booleano',
        listar: true,
        padrao: false,
        ajuda: 'Desmarcado: o produtor é sempre o funcionário do próprio usuário (travado). Marque em perfis como Administrador, Gestão, Supervisor.',
      },
    ],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'setores',
    tela: 'setor',
    modelo: 'setor',
    titulo: 'Setores',
    singular: 'setor',
    campos: [nome('Nome', 60)],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Funcionários (cadastro, sem login) ─────────────
  {
    chave: 'funcionarios',
    tela: 'funcionario',
    modelo: 'funcionario',
    titulo: 'Funcionários',
    singular: 'funcionário',
    campos: [
      nome('Nome', 150),
      { nome: 'cargo', rotulo: 'Cargo / função', tipo: 'texto', max: 60, listar: true, ajuda: 'Ex.: Corretora, Renovação, Sinistros, Coordenadora.' },
      { nome: 'setor_id', rotulo: 'Setor', tipo: 'referencia', referencia: { recurso: 'setores', relacao: 'setor', exibir: 'nome' }, listar: true },
      { nome: 'email', rotulo: 'E-mail', tipo: 'texto', max: 160, minusculas: true, listar: true },
      { nome: 'data_nascimento', rotulo: 'Nascimento', tipo: 'data', listar: true },
      { nome: 'observacao', rotulo: 'Observação', tipo: 'texto_longo', max: 500 },
    ],
    busca: ['nome', 'cargo', 'email'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    // Funcionários das lojas (usuário, 10/11/2026): os vendedores das concessionárias,
    // carga do DTWH (backend/scripts/importar-funcionarios-loja-dtwh.ts). Quem produz seguro
    // é outro cadastro: Produtores de loja.
    chave: 'funcionarios-loja',
    tela: 'funcionario_loja',
    modelo: 'funcionario_loja',
    titulo: 'Funcionários de loja',
    singular: 'funcionário de loja',
    campos: [
      nome('Nome', 150),
      { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf', listar: true },
      { nome: 'loja_id', rotulo: 'Loja', tipo: 'referencia', referencia: { recurso: 'lojas', relacao: 'loja', exibir: 'nome' }, listar: true },
      { nome: 'departamento', rotulo: 'Departamento', tipo: 'texto', max: 30, maiusculas: true, ajuda: 'NOVOS, USADOS, FROTA ou REPASSE.' },
      { nome: 'email', rotulo: 'E-mail', tipo: 'texto', max: 160, minusculas: true },
      { nome: 'telefone', rotulo: 'Telefone', tipo: 'texto', max: 20 },
      { nome: 'observacao', rotulo: 'Observação', tipo: 'texto_longo', max: 500 },
    ],
    busca: ['nome', 'cpf', 'email'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    // Produtores de loja (usuário, 10/11/2026): cadastro separado; quem produz seguro pelas
    // lojas (Teleport). É o produtor da cotação e do fechamento da apólice.
    chave: 'produtores-loja',
    tela: 'produtor_loja',
    modelo: 'produtor_loja',
    titulo: 'Produtores de loja',
    singular: 'produtor de loja',
    campos: [
      nome('Nome', 150),
      { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf', listar: true },
      { nome: 'loja_id', rotulo: 'Loja', tipo: 'referencia', referencia: { recurso: 'lojas', relacao: 'loja', exibir: 'nome' }, listar: true },
      { nome: 'email', rotulo: 'E-mail', tipo: 'texto', max: 160, minusculas: true, listar: true },
      { nome: 'telefone', rotulo: 'Telefone', tipo: 'texto', max: 20, listar: true },
      { nome: 'observacao', rotulo: 'Observação', tipo: 'texto_longo', max: 500 },
    ],
    busca: ['nome', 'cpf', 'email'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Lojas (usuário, 10/11/2026; carga do DTWH: backend/scripts/importar-lojas-dtwh.ts) ─────────────
  {
    chave: 'bandeiras',
    tela: 'bandeira',
    modelo: 'bandeira',
    titulo: 'Bandeiras',
    singular: 'bandeira',
    campos: [nome('Nome', 60)],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  {
    chave: 'lojas',
    tela: 'loja',
    modelo: 'loja',
    titulo: 'Lojas',
    singular: 'loja',
    campos: [
      nome('Nome', 150),
      {
        nome: 'bandeira_id',
        rotulo: 'Bandeira',
        tipo: 'referencia',
        obrigatorio: true,
        referencia: { recurso: 'bandeiras', relacao: 'bandeira', exibir: 'nome' },
        listar: true,
      },
      { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj', listar: true },
      {
        nome: 'municipio_id',
        rotulo: 'Município',
        tipo: 'referencia',
        referencia: { recurso: 'municipios', relacao: 'municipio', exibir: 'nome' },
        listar: true,
      },
      { nome: 'empresa', rotulo: 'Empresa (DMS)', tipo: 'numero', minimo: 0 },
      { nome: 'revenda', rotulo: 'Revenda (DMS)', tipo: 'numero', minimo: 0 },
      // Fora da lista e das seleções (usuário, 10/11/2026: sem os números na frente das lojas);
      // fica no banco porque é a chave da carga do DTWH.
      { nome: 'codigo', rotulo: 'Código (BI)', tipo: 'texto', obrigatorio: true, max: 20, ajuda: 'Chave da carga do DTWH; não aparece nas listas.' },
    ],
    busca: ['nome', 'cnpj'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Integrações ─────────────
  {
    chave: 'integracoes',
    tela: 'integracao',
    modelo: 'integracao',
    titulo: 'APIs externas',
    singular: 'integração',
    campos: [
      {
        nome: 'codigo',
        rotulo: 'Código',
        tipo: 'texto',
        obrigatorio: true,
        max: 60,
        minusculas: true,
        listar: true,
        ajuda: 'Identificador único, ex.: viacep_cep.',
      },
      nome('Nome', 120),
      {
        nome: 'tipo',
        rotulo: 'Tipo',
        tipo: 'selecao',
        obrigatorio: true,
        listar: true,
        opcoes: [
          { valor: 'CEP', rotulo: 'CEP' },
          { valor: 'CPF', rotulo: 'CPF' },
          { valor: 'CNPJ', rotulo: 'CNPJ' },
          { valor: 'SEGURADORA', rotulo: 'Seguradora' },
          { valor: 'IBGE', rotulo: 'IBGE (localidades)' },
          { valor: 'VEICULO', rotulo: 'Veículo (placa/chassi)' },
          { valor: 'FIPE', rotulo: 'Tabela FIPE' },
        ],
      },
      { nome: 'base_url', rotulo: 'URL base', tipo: 'url', max: 300, ajuda: 'Obrigatória para integração ativa.' },
      {
        nome: 'prioridade',
        rotulo: 'Prioridade',
        tipo: 'numero',
        obrigatorio: true,
        minimo: 1,
        maximo: 99,
        padrao: 1,
        listar: true,
        ajuda: '1 = principal; 2, 3... = reservas do mesmo tipo.',
      },
      { nome: 'timeout_ms', rotulo: 'Tempo limite (ms)', tipo: 'numero', obrigatorio: true, minimo: 100, maximo: 120000, padrao: 5000 },
      {
        nome: 'variavel_ambiente',
        rotulo: 'Variável de ambiente da chave',
        tipo: 'texto',
        max: 80,
        maiusculas: true,
        ajuda: 'Só o NOME da variável do .env (ex.: BRASILAPI_TOKEN). NUNCA cole a chave aqui.',
      },
      {
        nome: 'niveis',
        rotulo: 'Níveis de consulta (CPF/CNPJ)',
        tipo: 'multisselecao',
        opcoes: [
          { valor: 1, rotulo: '1 — validação/região' },
          { valor: 2, rotulo: '2 — situação cadastral' },
          { valor: 3, rotulo: '3 — dados completos' },
        ],
      },
      { nome: 'observacao', rotulo: 'Observação', tipo: 'texto_longo', max: 500 },
    ],
    busca: ['codigo', 'nome', 'tipo'],
    ordenarPor: [{ tipo: 'asc' }, { prioridade: 'asc' }],
    opcao: opcaoPorNome,
  },
  // ───────────── Endereços ─────────────
  {
    chave: 'estados',
    tela: 'estado',
    modelo: 'estado',
    titulo: 'Estados',
    singular: 'estado',
    campos: [
      { nome: 'sigla', rotulo: 'Sigla (UF)', tipo: 'texto', obrigatorio: true, max: 2, maiusculas: true, listar: true },
      nome('Nome', 60),
      {
        nome: 'codigo_ibge',
        rotulo: 'Código IBGE',
        tipo: 'numero',
        obrigatorio: true,
        minimo: 11,
        maximo: 53,
        listar: true,
        ajuda: 'Código IBGE do estado (2 dígitos). Sempre obrigatório.',
      },
    ],
    busca: ['sigla', 'nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: { select: { id: true, sigla: true, nome: true }, rotulo: (r) => `${r.sigla} — ${r.nome}` },
  },
  {
    chave: 'municipios',
    tela: 'municipio',
    modelo: 'municipio',
    titulo: 'Municípios',
    singular: 'município',
    campos: [
      nome('Nome', 120),
      {
        nome: 'estado_id',
        rotulo: 'Estado',
        tipo: 'referencia',
        obrigatorio: true,
        referencia: { recurso: 'estados', relacao: 'estado', exibir: 'sigla' },
        listar: true,
      },
      {
        nome: 'codigo_ibge',
        rotulo: 'Código IBGE',
        tipo: 'numero',
        obrigatorio: true,
        minimo: 1000000,
        maximo: 9999999,
        listar: true,
        ajuda: 'Código IBGE do município (7 dígitos). Sempre obrigatório.',
      },
    ],
    busca: ['nome'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: { select: { id: true, nome: true, estado: { select: { sigla: true } } }, rotulo: (r) => `${r.nome} — ${(r.estado as { sigla: string }).sigla}` },
  },
  {
    chave: 'logradouros',
    tela: 'logradouro',
    modelo: 'logradouro',
    titulo: 'Logradouros',
    singular: 'logradouro',
    campos: [
      {
        nome: 'tipo',
        rotulo: 'Tipo',
        tipo: 'selecao',
        obrigatorio: true,
        listar: true,
        padrao: 'Rua',
        opcoes: ['Rua', 'Avenida', 'Travessa', 'Alameda', 'Praça', 'Rodovia', 'Estrada', 'Largo', 'Viela', 'Servidão', 'Outro'].map((t) => ({
          valor: t,
          rotulo: t,
        })),
      },
      nome('Nome', 150),
      { nome: 'bairro', rotulo: 'Bairro', tipo: 'texto', max: 100, listar: true },
      { nome: 'cep', rotulo: 'CEP', tipo: 'cep', listar: true },
      {
        nome: 'municipio_id',
        rotulo: 'Município',
        tipo: 'referencia',
        obrigatorio: true,
        referencia: { recurso: 'municipios', relacao: 'municipio', exibir: 'nome' },
        listar: true,
      },
    ],
    busca: ['nome', 'bairro', 'cep'],
    ordenarPor: [{ nome: 'asc' }],
    opcao: { select: { id: true, tipo: true, nome: true }, rotulo: (r) => `${r.tipo} ${r.nome}` },
  },
];

export function recurso(chave: string): Recurso | undefined {
  return RECURSOS.find((r) => r.chave === chave);
}

/**
 * Campos como valem AGORA, conforme as variáveis de controle.
 * O código IBGE de Estados e Municípios é SEMPRE obrigatório (usuário,
 * 06/11/2026) e vem primeiro no Município. "Consulta de CEP por API" ligada:
 *  - Município: o código IBGE consulta o IBGE e trava nome e estado;
 *  - Logradouro: CEP consulta o endereço.
 * Desligada: Município é digitado à mão (código IBGE, nome e estado).
 */
export function camposEfetivos(r: Recurso, cepApi: boolean): Campo[] {
  const campos = r.campos.map((c) => ({ ...c }));
  if (r.chave === 'municipios') {
    const ibge = campos.find((c) => c.nome === 'codigo_ibge')!;
    if (cepApi) {
      ibge.consulta = 'ibge_municipio';
      ibge.ajuda = 'Digite os 7 dígitos: nome e estado vêm do IBGE.';
      for (const c of campos) if (c.nome === 'nome' || c.nome === 'estado_id') c.travado = true;
    } else {
      ibge.ajuda = 'Código IBGE do município (7 dígitos). Consulta por API desligada: preencha nome e estado à mão.';
    }
    return [ibge, ...campos.filter((c) => c !== ibge)];
  }
  if (!cepApi) return campos;
  if (r.chave === 'logradouros') {
    const cep = campos.find((c) => c.nome === 'cep')!;
    cep.consulta = 'cep';
    cep.ajuda = 'Digite o CEP: o endereço é buscado no sistema e, se não houver, nas APIs de CEP.';
    return [cep, ...campos.filter((c) => c !== cep)];
  }
  return campos;
}
