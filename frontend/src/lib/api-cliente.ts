/**
 * Chamadas à API a partir do NAVEGADOR (componentes 'use client').
 * Vai para /api/* na mesma origem (o Next repassa ao backend) e leva o
 * cookie de sessão sozinho. Erros viram ErroApi com a mensagem do backend,
 * já em português, pronta para mostrar.
 */
export class ErroApi extends Error {
  constructor(
    public status: number,
    mensagem: string,
    public codigo?: string,
  ) {
    super(mensagem);
  }
}

export async function api<T = unknown>(caminho: string, opcoes: { metodo?: string; corpo?: unknown } = {}): Promise<T> {
  const { metodo = 'GET', corpo } = opcoes;
  let resposta: Response;
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'content-type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      cache: 'no-store',
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Verifique a rede e tente de novo.');
  }

  if (resposta.status === 204) return undefined as T;
  const texto = await resposta.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = null;
  }

  if (!resposta.ok) {
    const d = (dados ?? {}) as { mensagem?: string; message?: string; erro?: string };
    const padrao =
      resposta.status === 401 ? 'Sua sessão expirou. Entre novamente.'
      : resposta.status === 403 ? 'Seu perfil não tem permissão para esta ação.'
      : 'Não foi possível concluir. Tente novamente.';
    throw new ErroApi(resposta.status, d.mensagem ?? d.message ?? padrao, d.erro);
  }
  return dados as T;
}

/** Mensagem amigável de qualquer erro. */
export function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'Não foi possível concluir. Tente novamente.';
}
