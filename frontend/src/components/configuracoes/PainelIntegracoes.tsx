'use client';

import { useId, useState, type FormEvent } from 'react';

import { PainelCadastro } from '@/components/cadastros/PainelCadastro';
import type { Registro } from '@/components/cadastros/tipos';
import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

interface ResultadoTeste {
  integracao: string;
  url: string;
  variavelAmbiente: string | null;
  chaveConfigurada: boolean;
  chaveEnviada: boolean;
  status: number | null;
  duracaoMs: number;
  erro: string | null;
  resposta: unknown;
}

const EXEMPLO: Record<string, { rotulo: string; exemplo: string }> = {
  CEP: { rotulo: 'CEP', exemplo: '80020-100' },
  CPF: { rotulo: 'CPF', exemplo: '529.982.247-25' },
  CNPJ: { rotulo: 'CNPJ', exemplo: '11.222.333/0001-81' },
  IBGE: { rotulo: 'Código IBGE do município', exemplo: '4106902' },
  SEGURADORA: { rotulo: 'Valor', exemplo: '' },
};

/**
 * Configurações › Integrações › APIs externas: cadastro genérico + botão
 * "Testar" por integração (chama aquela API e mostra a resposta crua).
 */
export function PainelIntegracoes(): React.JSX.Element {
  const permissao = usePermissaoTela('integracao');
  const [testando, setTestando] = useState<Registro | null>(null);
  return (
    <>
      <PainelCadastro
        recurso="integracoes"
        acoesExtras={(r) =>
          permissao?.editar && r.base_url ? (
            <button type="button" className="cad-acao" onClick={() => setTestando(r)}>
              Testar
            </button>
          ) : null
        }
      />
      {testando && <TesteIntegracao integracao={testando} aoFechar={() => setTestando(null)} />}
    </>
  );
}

function TesteIntegracao({ integracao, aoFechar }: { integracao: Registro; aoFechar: () => void }) {
  const id = useId();
  const tipo = String(integracao.tipo);
  const info = EXEMPLO[tipo] ?? EXEMPLO.SEGURADORA!;
  /** Seguradora: o teste confere URL e credenciais (token), sem valor para consultar. */
  const seguradora = tipo === 'SEGURADORA';
  const [valor, setValor] = useState(info.exemplo);
  const [resultado, setResultado] = useState<ResultadoTeste | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [testando, setTestando] = useState(false);

  async function testar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setTestando(true);
    try {
      setResultado(await api<ResultadoTeste>(`/api/integracoes/${integracao.id}/testar`, { metodo: 'POST', corpo: { valor } }));
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setTestando(false);
    }
  }

  const ok = resultado && resultado.status !== null && resultado.status < 400 && !resultado.erro;

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Testar — ${String(integracao.nome)}`}
      descricao={`${tipo} · ${String(integracao.base_url)}`}
      tamanho="largo"
      alturaFixa
    >
      <div className="modal__conteudo teste-api">
        <form className="teste-api__form" onSubmit={(e) => void testar(e)}>
          {seguradora ? (
            <button type="submit" className="botao botao--primario" disabled={testando} autoFocus>
              {testando ? 'Testando…' : 'Testar conexão'}
            </button>
          ) : (
            <>
              <label htmlFor={`${id}-valor`}>{info.rotulo}</label>
              <input id={`${id}-valor`} value={valor} onChange={(e) => setValor(e.target.value)} placeholder={info.exemplo} autoComplete="off" autoFocus />
              <button type="submit" className="botao botao--primario" disabled={testando || !valor.trim()}>
                {testando ? 'Consultando…' : 'Consultar'}
              </button>
            </>
          )}
        </form>
        <p className="texto-discreto teste-api__aviso">
          {seguradora
            ? `Confere a URL e as credenciais (${String(integracao.variavel_ambiente ?? '')}_* no .env do servidor) pedindo um token à seguradora, sem cotar. Fica registrado no log de integrações.`
            : 'Chama só esta API, sem cache e sem as variáveis de controle. Fica registrado no log de integrações.'}
        </p>

        {erro && (
          <p className="alerta alerta--erro" role="alert">
            {erro}
          </p>
        )}

        {resultado && (
          <>
            <dl className="teste-api__dados">
              <div>
                <dt>Status</dt>
                <dd>
                  <span className={`etiqueta ${ok ? 'etiqueta--ok' : 'etiqueta--atencao'}`}>{resultado.status ?? 'sem resposta'}</span>
                  {resultado.erro && <span className="teste-api__erro"> {resultado.erro}</span>}
                  {(resultado.status === 401 || resultado.status === 403) && (
                    <span className="teste-api__erro">
                      {' '}
                      {resultado.chaveEnviada
                        ? `A API recusou a chave de ${resultado.variavelAmbiente}. Se a API é aberta, deixe essa variável vazia no .env.`
                        : 'O provedor recusou o acesso deste servidor sem chave enviada (bloqueio do provedor ou API que exige chave).'}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Tempo</dt>
                <dd>{resultado.duracaoMs} ms</dd>
              </div>
              <div>
                <dt>Chave de API</dt>
                <dd>
                  {resultado.variavelAmbiente
                    ? `${resultado.variavelAmbiente}: ${resultado.chaveConfigurada ? 'preenchida no .env (enviada)' : 'vazia no .env — chamada sem chave (API aberta)'}`
                    : 'não usa chave'}
                </dd>
              </div>
              <div className="teste-api__url">
                <dt>URL</dt>
                <dd className="tabela__mono">{resultado.url}</dd>
              </div>
            </dl>
            <pre className="teste-api__json">{JSON.stringify(resultado.resposta, null, 2)}</pre>
          </>
        )}
      </div>
    </Modal>
  );
}

interface ResultadoConsulta {
  [chave: string]: unknown;
}

/**
 * Configurações › Integrações › Testar consultas: o caminho COMPLETO que o
 * sistema usa (banco/cache, variável de controle, APIs por prioridade).
 */
export function PainelTesteConsultas(): React.JSX.Element {
  const id = useId();
  const [tipo, setTipo] = useState<'cep' | 'cpf' | 'cnpj'>('cep');
  const [valor, setValor] = useState('80020-100');
  const [ignorarCache, setIgnorarCache] = useState(false);
  const [resultado, setResultado] = useState<{ status: number; dados: ResultadoConsulta } | null>(null);
  const [consultando, setConsultando] = useState(false);

  async function consultar(e: FormEvent) {
    e.preventDefault();
    setConsultando(true);
    setResultado(null);
    const caminho =
      tipo === 'cep'
        ? `/api/enderecos/cep/${encodeURIComponent(valor.replace(/\D/g, ''))}`
        : `/api/documentos/${tipo}/${encodeURIComponent(valor)}${ignorarCache ? '?forcar=1' : ''}`;
    try {
      setResultado({ status: 200, dados: await api<ResultadoConsulta>(caminho) });
    } catch (err) {
      const e2 = err as { status?: number; message?: string };
      setResultado({ status: e2.status ?? 0, dados: { mensagem: e2.message } });
    } finally {
      setConsultando(false);
    }
  }

  const exemplos = { cep: '80020-100', cpf: '529.982.247-25', cnpj: '11.222.333/0001-81' };
  const fonte = resultado?.dados.fonte as string | undefined;
  const rotuloFonte: Record<string, string> = {
    base: 'banco do sistema',
    cache: 'consulta guardada (cache)',
    api: 'API externa (agora)',
    local: 'só conferência local',
  };

  return (
    <div className="cad">
      <p className="texto-discreto teste-api__aviso">
        Mesma consulta que o sistema faz no cadastro: CEP procura no banco e, se a variável estiver ligada, nas APIs (e cadastra); CPF/CNPJ conferem os dígitos,
        depois o cache e, se ligado, as APIs.
      </p>
      <form className="teste-api__form" onSubmit={(e) => void consultar(e)}>
        <select
          aria-label="Tipo"
          className="cad-barra__filtro"
          value={tipo}
          onChange={(e) => {
            const t = e.target.value as typeof tipo;
            setTipo(t);
            setValor(exemplos[t]);
            setResultado(null);
          }}
        >
          <option value="cep">CEP</option>
          <option value="cpf">CPF</option>
          <option value="cnpj">CNPJ</option>
        </select>
        <input id={`${id}-v`} aria-label="Valor" value={valor} onChange={(e) => setValor(e.target.value)} autoComplete="off" />
        {tipo !== 'cep' && (
          <label className="cad-checkbox">
            <input type="checkbox" checked={ignorarCache} onChange={(e) => setIgnorarCache(e.target.checked)} />
            Ignorar cache
          </label>
        )}
        <button type="submit" className="botao botao--primario" disabled={consultando || !valor.trim()}>
          {consultando ? 'Consultando…' : 'Consultar'}
        </button>
      </form>

      {resultado && (
        <>
          <dl className="teste-api__dados">
            <div>
              <dt>Resultado</dt>
              <dd>
                <span className={`etiqueta ${resultado.status === 200 && resultado.dados.valido !== false ? 'etiqueta--ok' : 'etiqueta--atencao'}`}>
                  {resultado.status === 200 ? (resultado.dados.valido === false ? 'inválido' : 'ok') : resultado.status}
                </span>
              </dd>
            </div>
            {fonte && (
              <div>
                <dt>Veio de</dt>
                <dd>{rotuloFonte[fonte] ?? fonte}</dd>
              </div>
            )}
            {typeof resultado.dados.mensagem === 'string' && (
              <div className="teste-api__url">
                <dt>Mensagem</dt>
                <dd>{resultado.dados.mensagem}</dd>
              </div>
            )}
          </dl>
          <pre className="teste-api__json">{JSON.stringify(resultado.dados, null, 2)}</pre>
        </>
      )}
    </div>
  );
}
