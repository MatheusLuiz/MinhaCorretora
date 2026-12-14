/**
 * Erro de regra de negócio: o serviço recusa algo e a tela deve mostrar a mensagem.
 * O tratador global (hooks/erros.ts) responde { erro: codigo, mensagem } com o status.
 *   throw new ErroNegocio('Escolha o cliente.')                    → 400 { erro: 'invalido' }
 *   throw new ErroNegocio('Pendência não encontrada.', 404)        → 404 { erro: 'nao_encontrado' }
 *   throw new ErroNegocio('Consulta desligada.', 409, 'desligada') → 409 { erro: 'desligada' }
 */
export class ErroNegocio extends Error {
  constructor(
    mensagem: string,
    public status = 400,
    public codigo: string = status === 404 ? 'nao_encontrado' : 'invalido',
  ) {
    super(mensagem);
    this.name = 'ErroNegocio';
  }
}
