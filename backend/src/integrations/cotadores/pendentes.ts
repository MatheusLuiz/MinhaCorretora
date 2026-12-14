import { exigirSegredo, requisitar, urlBase } from './http';
import { ErroCotador, type Cotador } from './tipos';

/**
 * Seguradoras cuja API de COTAÇÃO ainda não está documentada/liberada para a corretora (24/11/2026).
 * A estrutura (integração, segredos no .env, botão Calcular, histórico) já está pronta: quando a
 * documentação chegar, basta escrever o `cotar` seguindo hdi.ts / suhai.ts.
 */

const aguardando =
  (nome: string, detalhe: string): Cotador['cotar'] =>
  async () => {
    throw new ErroCotador(`${nome}: integração preparada, aguardando a API de cotação. ${detalhe}`);
  };

/**
 * Porto Seguro (https://dev.portoseguro.com.br): o portal público só mostra o token (OAuth2
 * client_credentials, Basic client_id:client_secret em POST /oauth/v2/access-token) e o
 * credenciamento de corretores. Ambientes: portoapi-sandbox / portoapi-hml / portoapi.portoseguro.com.br.
 * .env: PORTO_CLIENT_ID, PORTO_CLIENT_SECRET.
 */
export const porto: Cotador = {
  codigo: 'porto_cotacao',
  ramos: ['auto'],
  segredos: ['CLIENT_ID', 'CLIENT_SECRET'],
  pendente: 'A Porto ainda não liberou a API de cotação (o portal só mostra autenticação).',
  cotar: aguardando('Porto', 'O portal público só mostra autenticação; pedir à Porto a API de cotação Auto.'),
  async testar(ctx) {
    const basic = Buffer.from(`${exigirSegredo(ctx, 'CLIENT_ID')}:${exigirSegredo(ctx, 'CLIENT_SECRET')}`).toString('base64');
    const r = await requisitar(ctx, {
      metodo: 'POST',
      url: `${urlBase(ctx)}/oauth/v2/access-token`,
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      corpo: 'grant_type=client_credentials',
      logExtra: { etapa: 'token' },
    });
    const tok = (r.json as { access_token?: string } | null)?.access_token;
    if (r.status >= 400 || !tok) throw new ErroCotador(`Token da Porto falhou (HTTP ${r.status}).`);
    return 'Autenticação na Porto OK (token gerado).';
  },
};

/**
 * Bradesco Seguros (https://apiportal.bradescoseguros.com.br): REST + OAuth (client-id/secret) com
 * certificado (mTLS; em produção ICP-Brasil A1). Cotação Residencial documentada no portal; Auto em
 * outro endereço (dsv.bradseg.com.br) ainda não lido. .env: BRADESCO_CLIENT_ID, BRADESCO_CLIENT_SECRET
 * (+ caminho/senha do certificado, quando vier).
 */
export const bradesco: Cotador = {
  codigo: 'bradesco_cotacao',
  ramos: ['auto', 'residencial'],
  segredos: ['CLIENT_ID', 'CLIENT_SECRET'],
  pendente: 'O Bradesco exige credencial + certificado digital; aguardando a liberação.',
  cotar: aguardando('Bradesco', 'Exige credencial e certificado digital (mTLS) liberados pelo Bradesco.'),
};

/** Tokio Marine (integracao.tokiomarine.com.br): documentação só com acesso de parceiro. */
export const tokio: Cotador = {
  codigo: 'tokio_cotacao',
  ramos: ['auto'],
  segredos: [],
  pendente: 'A Tokio só abre a documentação para parceiro cadastrado.',
  cotar: aguardando('Tokio Marine', 'A documentação só abre com acesso de parceiro.'),
};
