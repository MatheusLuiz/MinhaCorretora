/**
 * Traduz erros do PostgreSQL (via Prisma) em respostas para a tela.
 *
 * O Prisma 7 com driver adapter embrulha o erro do banco em camadas
 * (PrismaClientKnownRequestError -> meta.driverAdapterError -> cause...).
 * Em vez de depender do formato exato de cada versão, procuramos o
 * SQLSTATE (5 caracteres) e a mensagem original em qualquer nível.
 */

export interface ErroTraduzido {
  status: number;
  corpo: { erro: string; mensagem: string };
}

function vasculhar(obj: unknown, visitados = new Set<unknown>()): { sqlstate?: string; mensagem?: string; restricao?: string; prismaCode?: string } {
  const achado: { sqlstate?: string; mensagem?: string; restricao?: string; prismaCode?: string } = {};
  const pilha: unknown[] = [obj];
  while (pilha.length) {
    const atual = pilha.pop();
    if (!atual || typeof atual !== 'object' || visitados.has(atual)) continue;
    visitados.add(atual);
    const o = atual as Record<string, unknown>;
    for (const chave of ['originalCode', 'code']) {
      const v = o[chave];
      if (typeof v === 'string') {
        // originalCode é sempre o SQLSTATE do banco (P0001 = RAISE das triggers, que parece código do Prisma).
        if (chave === 'code' && /^P\d{4}$/.test(v)) achado.prismaCode ??= v;
        else if (/^[0-9A-Z]{5}$/.test(v)) achado.sqlstate ??= v;
      }
    }
    if (typeof o.originalMessage === 'string') achado.mensagem ??= o.originalMessage;
    for (const chave of ['constraint', 'constraint_name']) {
      if (typeof o[chave] === 'string') achado.restricao ??= o[chave] as string;
    }
    if (o.constraint && typeof o.constraint === 'object') {
      const c = o.constraint as Record<string, unknown>;
      if (typeof c.index === 'string') achado.restricao ??= c.index;
      if (Array.isArray(c.fields)) achado.restricao ??= (c.fields as string[]).join(',');
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') pilha.push(v);
    if (atual instanceof Error && atual.cause) pilha.push(atual.cause);
  }
  return achado;
}

export function traduzirErroBanco(erro: unknown, singular = 'registro'): ErroTraduzido | null {
  const { sqlstate, mensagem, restricao, prismaCode } = vasculhar(erro);
  const texto = `${restricao ?? ''} ${mensagem ?? ''} ${erro instanceof Error ? erro.message : ''}`;

  // 23505 / P2002: valor repetido em campo único
  if (sqlstate === '23505' || prismaCode === 'P2002') {
    const campo = /_(nome|sigla|cnpj|codigo_susep|codigo_ibge|codigo|email|padrao)_uk|"?(nome|sigla|cnpj|codigo|email)"?/.exec(texto);
    const qual = campo?.[1] ?? campo?.[2];
    const rotulos: Record<string, string> = {
      nome: 'esse nome',
      sigla: 'essa sigla',
      cnpj: 'esse CNPJ',
      codigo_susep: 'esse código SUSEP',
      codigo_ibge: 'esse código IBGE',
      codigo: 'esse código',
      email: 'esse e-mail',
    };
    return {
      status: 409,
      corpo: {
        erro: 'duplicado',
        mensagem: `Já existe ${singular === 'registro' ? 'um registro' : singular} com ${qual ? (rotulos[qual] ?? qual) : 'esses dados'}.`,
      },
    };
  }

  // 23503 / P2003: chave estrangeira (registro em uso, ou referência inexistente)
  if (sqlstate === '23503' || prismaCode === 'P2003') {
    if (/delete|exclu|update or delete|ainda é referenciad|is still referenced/i.test(texto)) {
      return {
        status: 409,
        corpo: { erro: 'em_uso', mensagem: `Este ${singular} está em uso em outros cadastros e não pode ser excluído. Desabilite-o em vez de excluir.` },
      };
    }
    return { status: 400, corpo: { erro: 'referencia_invalida', mensagem: 'Um dos itens selecionados não existe mais. Atualize a tela e tente de novo.' } };
  }

  // 23514: regra (CHECK) do banco
  if (sqlstate === '23514') {
    const mensagens: Record<string, string> = {
      seguradora_cnpj_ck: 'CNPJ inválido (dígitos verificadores não conferem).',
      integracao_variavel_ck: 'Informe só o NOME da variável de ambiente (letras maiúsculas, números e _), nunca a chave.',
      integracao_ativa_url_ck: 'Integração ativa precisa de URL base.',
      integracao_url_ck: 'A URL base deve começar com http:// ou https://.',
      estado_sigla_ck: 'A sigla deve ter 2 letras.',
      logradouro_cep_ck: 'CEP deve ter 8 dígitos.',
      municipio_ibge_ck: 'Código IBGE do município deve ter 7 dígitos.',
      estado_ibge_ck: 'Código IBGE do estado deve estar entre 11 e 53.',
      funcionario_email_ck: 'E-mail inválido.',
      funcionario_nascimento_ck: 'Data de nascimento fora do intervalo.',
      importacao_modelo_colunas_ck: 'Modelo de produção precisa da coluna que identifica o relatório e da coluna da data.',
    };
    const chave = Object.keys(mensagens).find((k) => texto.includes(k));
    return { status: 400, corpo: { erro: 'invalido', mensagem: chave ? mensagens[chave]! : 'Algum valor não atende às regras do cadastro.' } };
  }

  // P0001: RAISE EXCEPTION das nossas funções/triggers (mensagem já em português)
  if (sqlstate === 'P0001' && mensagem) {
    return { status: 400, corpo: { erro: 'regra', mensagem } };
  }

  // 23502: NOT NULL
  if (sqlstate === '23502') {
    return { status: 400, corpo: { erro: 'obrigatorio', mensagem: 'Preencha os campos obrigatórios.' } };
  }

  // P2025: registro não encontrado
  if (prismaCode === 'P2025') {
    return { status: 404, corpo: { erro: 'nao_encontrado', mensagem: `${singular[0]!.toUpperCase()}${singular.slice(1)} não encontrado(a).` } };
  }

  return null;
}
