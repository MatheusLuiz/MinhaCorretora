'use client';

import { useEffect, useId, useState } from 'react';

import { api, mensagemDeErro } from '@/lib/api-cliente';

/**
 * Veículo e perfil da cotação de Auto (usuário, 09/11/2026) — o que as
 * seguradoras pedem para cotar; base para a cotação automática futura.
 *
 *  1. Consultar: placa ou chassi. Com provedor contratado (integração
 *     VEICULO) os dados vêm sozinhos; sem ele, o chassi ainda dá o
 *     fabricante e o ano do modelo, e o resto sai da tabela FIPE.
 *  2. Tabela FIPE: tipo › marca › modelo › ano = valor, código e combustível.
 *  3. Veículo: os dados (editáveis), 0 km, blindado, kit gás.
 *  4. Perfil: CEP de pernoite (vem o do cliente), uso, condutor principal,
 *     garagem em casa/trabalho, jovem condutor.
 */

interface Dados {
  placa: string;
  chassi: string;
  renavam: string;
  fipeTipo: 'carros' | 'motos' | 'caminhoes';
  fipeCodigo: string;
  fipeValor: number | null;
  fipeReferencia: string;
  marca: string;
  modelo: string;
  anoFabricacao: number | null;
  anoModelo: number | null;
  combustivel: string;
  cor: string;
  zeroKm: boolean;
  blindado: boolean;
  kitGas: boolean;
  cepPernoite: string;
  uso: 'particular' | 'aplicativo' | 'comercial';
  condutorESegurado: boolean;
  condutorNome: string;
  condutorCpf: string;
  condutorNascimento: string;
  condutorSexo: string;
  condutorEstadoCivil: string;
  garagemCasa: '' | 'sim' | 'nao';
  garagemTrabalho: '' | 'sim' | 'nao' | 'nao_usa';
  jovemCondutor: boolean | null;
  fonte: 'manual' | 'fipe' | 'consulta';
  /** Outros condutores além do principal (usuário, 24/11/2026). */
  condutores: Condutor[];
}

interface Condutor {
  nome: string;
  cpf: string;
  nascimento: string;
  sexo: string;
  estadoCivil: string;
  /** filho / conjuge / pai_mae / irmao / outro */
  relacao: string;
}
const CONDUTOR_VAZIO: Condutor = { nome: '', cpf: '', nascimento: '', sexo: '', estadoCivil: '', relacao: '' };
/** Idade hoje a partir de "AAAA-MM-DD" (null se vazio). */
const idade = (nasc: string): number | null => {
  const m = nasc.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const h = new Date();
  let i = h.getFullYear() - Number(m[1]);
  if (h.getMonth() + 1 < Number(m[2]) || (h.getMonth() + 1 === Number(m[2]) && h.getDate() < Number(m[3]))) i--;
  return i;
};

interface Resposta {
  cotacaoId: number;
  status: string;
  ramo: string;
  editavel: boolean;
  cepCliente: string | null;
  dados: (Dados & { atualizadoEm: string }) | null;
}

interface Opcao {
  codigo: string;
  nome: string;
}

const VAZIO: Dados = {
  placa: '',
  chassi: '',
  renavam: '',
  fipeTipo: 'carros',
  fipeCodigo: '',
  fipeValor: null,
  fipeReferencia: '',
  marca: '',
  modelo: '',
  anoFabricacao: null,
  anoModelo: null,
  combustivel: '',
  cor: '',
  zeroKm: false,
  blindado: false,
  kitGas: false,
  cepPernoite: '',
  uso: 'particular',
  condutorESegurado: true,
  condutorNome: '',
  condutorCpf: '',
  condutorNascimento: '',
  condutorSexo: '',
  condutorEstadoCivil: '',
  garagemCasa: '',
  garagemTrabalho: '',
  jovemCondutor: null,
  fonte: 'manual',
  condutores: [],
};

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const soDigitos = (s: string) => s.replace(/\D/g, '');
const mascaraCep = (s: string) => soDigitos(s).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
const mascaraCpf = (s: string) =>
  soDigitos(s)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
const mascaraPlaca = (s: string) => {
  const p = s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  return p.length > 3 ? `${p.slice(0, 3)}-${p.slice(3)}` : p;
};
const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * `parte` (usuário, 24/11/2026: "primeiro vem os dados do veículo, depois a aba perfil de uso e depois a de
 * seguradoras e valores"): a janela da cotação mostra o veículo (consulta, FIPE, veículo) e o perfil de uso
 * em abas separadas. É o mesmo formulário (um só estado e um só salvar); a aba só escolhe o que aparece.
 */
export function DadosAuto({
  cotacaoId,
  aoSalvar,
  rodape,
  parte = 'tudo',
}: {
  cotacaoId: number;
  aoSalvar?: () => void;
  rodape: (salvar: () => Promise<boolean>, salvando: boolean) => React.ReactNode;
  parte?: 'veiculo' | 'perfil' | 'tudo';
}): React.JSX.Element {
  const id = useId();
  const [info, setInfo] = useState<Resposta | null>(null);
  const [d, setD] = useState<Dados>(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // consulta
  const [consultando, setConsultando] = useState(false);
  const [resultado, setResultado] = useState<{ tipo: 'ok' | 'aviso' | 'erro'; texto: string } | null>(null);
  // FIPE
  const [marcas, setMarcas] = useState<Opcao[]>([]);
  const [marca, setMarca] = useState('');
  const [modelos, setModelos] = useState<Opcao[]>([]);
  const [filtroModelo, setFiltroModelo] = useState('');
  const [modelo, setModelo] = useState('');
  const [anos, setAnos] = useState<Opcao[]>([]);
  const [ano, setAno] = useState('');
  const [carregandoFipe, setCarregandoFipe] = useState(false);

  useEffect(() => {
    let cancelado = false;
    api<Resposta>(`/api/cotacoes/${cotacaoId}/auto`)
      .then((r) => {
        if (cancelado) return;
        setInfo(r);
        // Sem dados ainda: o CEP de pernoite começa com o CEP do cliente.
        setD(r.dados ? { ...VAZIO, ...r.dados, placa: r.dados.placa ? mascaraPlaca(r.dados.placa) : '', cepPernoite: mascaraCep(r.dados.cepPernoite), condutorCpf: mascaraCpf(r.dados.condutorCpf), condutores: (r.dados.condutores ?? []).map((c) => ({ ...c, cpf: mascaraCpf(c.cpf) })) } : { ...VAZIO, cepPernoite: r.cepCliente ? mascaraCep(r.cepCliente) : '' });
      })
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [cotacaoId]);

  // Marcas da FIPE do tipo escolhido.
  const tipoFipe = d.fipeTipo;
  useEffect(() => {
    let cancelado = false;
    api<Opcao[]>(`/api/veiculos/fipe/marcas?tipo=${tipoFipe}`)
      .then((l) => !cancelado && setMarcas(l))
      .catch((e) => !cancelado && setErro(mensagemDeErro(e)));
    return () => {
      cancelado = true;
    };
  }, [tipoFipe]);

  const editavel = info?.editavel ?? false;
  const alterar = (parcial: Partial<Dados>) => {
    setOk(null);
    setErro(null);
    setD((x) => ({ ...x, ...parcial }));
  };

  async function escolherMarca(codigo: string) {
    setMarca(codigo);
    setModelo('');
    setModelos([]);
    setAno('');
    setAnos([]);
    setFiltroModelo('');
    if (!codigo) return;
    setCarregandoFipe(true);
    try {
      setModelos(await api<Opcao[]>(`/api/veiculos/fipe/modelos?tipo=${d.fipeTipo}&marca=${codigo}`));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregandoFipe(false);
    }
  }

  async function escolherModelo(codigo: string) {
    setModelo(codigo);
    setAno('');
    setAnos([]);
    if (!codigo) return;
    setCarregandoFipe(true);
    try {
      setAnos(await api<Opcao[]>(`/api/veiculos/fipe/anos?tipo=${d.fipeTipo}&marca=${marca}&modelo=${codigo}`));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregandoFipe(false);
    }
  }

  async function escolherAno(codigo: string) {
    setAno(codigo);
    if (!codigo) return;
    setCarregandoFipe(true);
    try {
      const v = await api<{ valor: number | null; marca: string; modelo: string; anoModelo: number | null; zeroKm: boolean; combustivel: string; codigoFipe: string; referencia: string }>(
        `/api/veiculos/fipe/valor?tipo=${d.fipeTipo}&marca=${marca}&modelo=${modelo}&ano=${codigo}`,
      );
      alterar({
        marca: v.marca,
        modelo: v.modelo,
        anoModelo: v.anoModelo ?? new Date().getFullYear(),
        zeroKm: v.zeroKm,
        combustivel: v.combustivel,
        fipeCodigo: v.codigoFipe,
        fipeValor: v.valor,
        fipeReferencia: v.referencia,
        fonte: d.fonte === 'consulta' ? 'consulta' : 'fipe',
      });
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregandoFipe(false);
    }
  }

  async function consultar(tipo: 'placa' | 'chassi') {
    const valor = tipo === 'placa' ? d.placa.replace(/[^A-Za-z0-9]/g, '') : d.chassi;
    if (!valor) return setResultado({ tipo: 'erro', texto: tipo === 'placa' ? 'Informe a placa.' : 'Informe o chassi.' });
    setConsultando(true);
    setResultado(null);
    try {
      const r = await api<{
        disponivel: boolean;
        mensagem?: string;
        doCache?: boolean;
        dados?: { placa: string | null; chassi: string | null; renavam: string | null; marca: string | null; modelo: string | null; anoFabricacao: number | null; anoModelo: number | null; combustivel: string | null; cor: string | null; fipeCodigo: string | null; fipeValor: number | null };
        decodificado: { fabricante: string | null; anoModelo: number | null } | null;
      }>(`/api/veiculos/consulta?${new URLSearchParams({ [tipo]: valor })}`);
      if (r.disponivel && r.dados) {
        const x = r.dados;
        alterar({
          placa: x.placa ? mascaraPlaca(x.placa) : d.placa,
          chassi: x.chassi ?? d.chassi,
          renavam: x.renavam ?? d.renavam,
          marca: x.marca ?? d.marca,
          modelo: x.modelo ?? d.modelo,
          anoFabricacao: x.anoFabricacao ?? d.anoFabricacao,
          anoModelo: x.anoModelo ?? d.anoModelo,
          combustivel: x.combustivel ?? d.combustivel,
          cor: x.cor ?? d.cor,
          fipeCodigo: x.fipeCodigo ?? d.fipeCodigo,
          fipeValor: x.fipeValor ?? d.fipeValor,
          fonte: 'consulta',
        });
        setResultado({ tipo: 'ok', texto: `Veículo encontrado${r.doCache ? ' (consulta já feita antes)' : ''}. Confira os dados abaixo.` });
      } else {
        const dec = r.decodificado;
        if (dec?.anoModelo && !d.anoModelo) alterar({ anoModelo: dec.anoModelo });
        const doChassi = dec ? ` Pelo chassi: ${[dec.fabricante, dec.anoModelo ? `ano/modelo ${dec.anoModelo}` : null].filter(Boolean).join(', ') || 'sem informações'}.` : '';
        setResultado({ tipo: 'aviso', texto: `${r.mensagem ?? 'Sem dados.'}${doChassi}` });
      }
    } catch (e) {
      setResultado({ tipo: 'erro', texto: mensagemDeErro(e) });
    } finally {
      setConsultando(false);
    }
  }

  async function salvar(): Promise<boolean> {
    if (!editavel) return true;
    setErro(null);
    setOk(null);
    setSalvando(true);
    try {
      await api(`/api/cotacoes/${cotacaoId}/auto`, {
        metodo: 'PUT',
        corpo: { ...d, placa: d.placa.replace(/[^A-Za-z0-9]/g, ''), cepPernoite: soDigitos(d.cepPernoite), condutorCpf: soDigitos(d.condutorCpf), condutores: d.condutores.map((c) => ({ ...c, cpf: soDigitos(c.cpf) })) },
      });
      setOk('Dados do veículo salvos.');
      aoSalvar?.();
      return true;
    } catch (e) {
      setErro(mensagemDeErro(e));
      return false;
    } finally {
      setSalvando(false);
    }
  }

  const termoModelo = normalizar(filtroModelo.trim());
  const modelosVisiveis = termoModelo ? modelos.filter((m) => normalizar(m.nome).includes(termoModelo)) : modelos;
  const r = (campo: string, texto: string) => <label htmlFor={`${id}-${campo}`}>{texto}</label>;

  return (
    <div className="valores">
      <div className="valores__corpo auto">
        {!info && !erro && <p className="texto-discreto">Carregando…</p>}
        {info && !editavel && <p className="alerta alerta--aviso">Cotação {info.status.toLowerCase()}: os dados do veículo só podem ser consultados.</p>}

        <fieldset className="auto__campos" disabled={!editavel}>
          {parte !== 'perfil' && (
          <>
          {/* ─── 1. Consultar ─── */}
          <section className="cliente__secao">
            <h3 className="cliente__secao-titulo">Consultar veículo</h3>
            <div className="cliente__grade cliente__grade--12">
              <div className="cad-campo cliente__c3">
                {r('placa', 'Placa')}
                <div className="auto__consulta">
                  <input id={`${id}-placa`} value={d.placa} onChange={(e) => alterar({ placa: mascaraPlaca(e.target.value) })} placeholder="ABC-1D23" autoComplete="off" />
                  <button type="button" className="botao botao--discreto" disabled={consultando} onClick={() => void consultar('placa')}>
                    Consultar
                  </button>
                </div>
              </div>
              <div className="cad-campo cliente__c6">
                {r('chassi', 'Chassi')}
                <div className="auto__consulta">
                  <input
                    id={`${id}-chassi`}
                    value={d.chassi}
                    onChange={(e) => alterar({ chassi: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17) })}
                    placeholder="17 caracteres"
                    autoComplete="off"
                    className="tabela__mono"
                  />
                  <button type="button" className="botao botao--discreto" disabled={consultando} onClick={() => void consultar('chassi')}>
                    Consultar
                  </button>
                </div>
              </div>
              <div className="cad-campo cliente__c3">
                {r('renavam', 'Renavam')}
                <input id={`${id}-renavam`} value={d.renavam} onChange={(e) => alterar({ renavam: soDigitos(e.target.value).slice(0, 11) })} inputMode="numeric" autoComplete="off" />
              </div>
            </div>
            {consultando && <p className="texto-discreto">Consultando…</p>}
            {resultado && <p className={`alerta ${resultado.tipo === 'ok' ? 'alerta--sucesso' : resultado.tipo === 'erro' ? 'alerta--erro' : 'alerta--aviso'} auto__resultado`}>{resultado.texto}</p>}
          </section>

          {/* ─── 2. FIPE ─── */}
          <section className="cliente__secao">
            <h3 className="cliente__secao-titulo">Tabela FIPE{carregandoFipe && <span className="cad-campo__auto"> · carregando…</span>}</h3>
            <div className="cliente__grade cliente__grade--12">
              <div className="cad-campo cliente__c2">
                {r('fipe-tipo', 'Tipo')}
                <select
                  id={`${id}-fipe-tipo`}
                  value={d.fipeTipo}
                  onChange={(e) => {
                    alterar({ fipeTipo: e.target.value as Dados['fipeTipo'] });
                    void escolherMarca('');
                  }}
                >
                  <option value="carros">Carro</option>
                  <option value="motos">Moto</option>
                  <option value="caminhoes">Caminhão</option>
                </select>
              </div>
              <div className="cad-campo cliente__c3">
                {r('fipe-marca', 'Marca')}
                <select id={`${id}-fipe-marca`} value={marca} onChange={(e) => void escolherMarca(e.target.value)}>
                  <option value="">Selecione…</option>
                  {marcas.map((m) => (
                    <option key={m.codigo} value={m.codigo}>
                      {m.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="cad-campo cliente__c4">
                {r('fipe-modelo', 'Modelo')}
                {/* Um campo só (usuário, 24/11/2026: layout ruim com o filtro e a lista um embaixo do outro):
                    digita e escolhe na lista; ao bater com um modelo, carrega os anos. */}
                <input
                  id={`${id}-fipe-modelo`}
                  list={`${id}-fipe-modelos`}
                  placeholder={marca ? `Digite ou escolha (${modelos.length} modelos)` : 'Escolha a marca'}
                  value={filtroModelo}
                  onChange={(e) => {
                    const v = e.target.value;
                    setFiltroModelo(v);
                    const m = modelos.find((x) => x.nome === v);
                    if (m && m.codigo !== modelo) void escolherModelo(m.codigo);
                    else if (!m && modelo) void escolherModelo('');
                  }}
                  disabled={!marca}
                  autoComplete="off"
                />
                <datalist id={`${id}-fipe-modelos`}>
                  {modelosVisiveis.map((m) => (
                    <option key={m.codigo} value={m.nome} />
                  ))}
                </datalist>
              </div>
              <div className="cad-campo cliente__c3">
                {r('fipe-ano', 'Ano / combustível')}
                <select id={`${id}-fipe-ano`} value={ano} onChange={(e) => void escolherAno(e.target.value)} disabled={!modelo}>
                  <option value="">{modelo ? 'Selecione…' : '—'}</option>
                  {anos.map((a) => (
                    <option key={a.codigo} value={a.codigo}>
                      {a.nome}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {d.fipeValor !== null && (
              <div className="auto__fipe" aria-live="polite">
                <span>Valor FIPE</span>
                <strong>{moeda.format(d.fipeValor)}</strong>
                <small>
                  código {d.fipeCodigo || '—'}
                  {d.fipeReferencia ? ` · ${d.fipeReferencia}` : ''}
                </small>
              </div>
            )}
          </section>

          {/* ─── 3. Veículo ─── */}
          <section className="cliente__secao">
            <h3 className="cliente__secao-titulo">
              Veículo{d.fonte !== 'manual' && <span className="cad-campo__auto"> · {d.fonte === 'fipe' ? 'preenchido pela FIPE' : 'preenchido pela consulta'}</span>}
            </h3>
            <div className="cliente__grade cliente__grade--12">
              <div className="cad-campo cliente__c3">
                {r('marca', 'Marca')}
                <input id={`${id}-marca`} value={d.marca} onChange={(e) => alterar({ marca: e.target.value })} maxLength={80} />
              </div>
              <div className="cad-campo cliente__c5">
                {r('modelo', 'Modelo / versão')}
                <input id={`${id}-modelo`} value={d.modelo} onChange={(e) => alterar({ modelo: e.target.value })} maxLength={150} />
              </div>
              <div className="cad-campo cliente__c2">
                {r('combustivel', 'Combustível')}
                <input id={`${id}-combustivel`} value={d.combustivel} onChange={(e) => alterar({ combustivel: e.target.value })} maxLength={40} />
              </div>
              <div className="cad-campo cliente__c2">
                {r('cor', 'Cor')}
                <input id={`${id}-cor`} value={d.cor} onChange={(e) => alterar({ cor: e.target.value })} maxLength={40} />
              </div>
              <div className="cad-campo cliente__c2">
                {r('ano-fab', 'Ano fabricação')}
                <input
                  id={`${id}-ano-fab`}
                  value={d.anoFabricacao ?? ''}
                  onChange={(e) => alterar({ anoFabricacao: soDigitos(e.target.value) ? Number(soDigitos(e.target.value).slice(0, 4)) : null })}
                  inputMode="numeric"
                />
              </div>
              <div className="cad-campo cliente__c2">
                {r('ano-mod', 'Ano modelo')}
                <input
                  id={`${id}-ano-mod`}
                  value={d.anoModelo ?? ''}
                  onChange={(e) => alterar({ anoModelo: soDigitos(e.target.value) ? Number(soDigitos(e.target.value).slice(0, 4)) : null })}
                  inputMode="numeric"
                />
              </div>
              <div className="cad-campo cliente__c8 auto__marcas">
                <label className="cad-checkbox">
                  <input type="checkbox" checked={d.zeroKm} onChange={(e) => alterar({ zeroKm: e.target.checked })} /> 0 km
                </label>
                <label className="cad-checkbox">
                  <input type="checkbox" checked={d.blindado} onChange={(e) => alterar({ blindado: e.target.checked })} /> Blindado
                </label>
                <label className="cad-checkbox">
                  <input type="checkbox" checked={d.kitGas} onChange={(e) => alterar({ kitGas: e.target.checked })} /> Kit gás (GNV)
                </label>
              </div>
            </div>
          </section>

          </>
          )}

          {/* ─── 4. Perfil ─── */}
          {parte !== 'veiculo' && (
          <section className="cliente__secao">
            <h3 className="cliente__secao-titulo">Perfil de uso</h3>
            <div className="cliente__grade cliente__grade--12">
              <div className="cad-campo cliente__c2">
                {r('cep', 'CEP de pernoite')}
                <input id={`${id}-cep`} value={d.cepPernoite} onChange={(e) => alterar({ cepPernoite: mascaraCep(e.target.value) })} inputMode="numeric" placeholder="00000-000" />
              </div>
              <div className="cad-campo cliente__c3">
                {r('uso', 'Uso do veículo')}
                <select id={`${id}-uso`} value={d.uso} onChange={(e) => alterar({ uso: e.target.value as Dados['uso'] })}>
                  <option value="particular">Particular</option>
                  <option value="aplicativo">Aplicativo (Uber, 99…)</option>
                  <option value="comercial">Comercial</option>
                </select>
              </div>
              <div className="cad-campo cliente__c2">
                {r('gar-casa', 'Garagem em casa')}
                <select id={`${id}-gar-casa`} value={d.garagemCasa} onChange={(e) => alterar({ garagemCasa: e.target.value as Dados['garagemCasa'] })}>
                  <option value="">—</option>
                  <option value="sim">Sim</option>
                  <option value="nao">Não</option>
                </select>
              </div>
              <div className="cad-campo cliente__c3">
                {r('gar-trab', 'Garagem no trabalho')}
                <select id={`${id}-gar-trab`} value={d.garagemTrabalho} onChange={(e) => alterar({ garagemTrabalho: e.target.value as Dados['garagemTrabalho'] })}>
                  <option value="">—</option>
                  <option value="sim">Sim</option>
                  <option value="nao">Não</option>
                  <option value="nao_usa">Não usa para trabalhar</option>
                </select>
              </div>
              {/* Pergunta do jovem condutor como lista, na mesma linha dos outros campos (24/11/2026). */}
              <div className="cad-campo cliente__c2">
                <label htmlFor={`${id}-jovem`} title="Mora com alguém de 18 a 25 anos que dirige o veículo?">
                  Condutor 18–25 anos?
                </label>
                <select
                  id={`${id}-jovem`}
                  title="Mora com alguém de 18 a 25 anos que dirige o veículo?"
                  value={d.jovemCondutor === null ? '' : d.jovemCondutor ? 'sim' : 'nao'}
                  onChange={(e) => {
                    const sim = e.target.value === 'sim';
                    // "Sim": já abre um condutor para cadastrar o jovem (usuário, 24/11/2026).
                    alterar({
                      jovemCondutor: e.target.value === '' ? null : sim,
                      ...(sim && d.condutores.length === 0 ? { condutores: [{ ...CONDUTOR_VAZIO, relacao: 'filho' }] } : {}),
                    });
                  }}
                >
                  <option value="">—</option>
                  <option value="sim">Sim, mora e dirige</option>
                  <option value="nao">Não</option>
                </select>
              </div>
              <div className="cad-campo cliente__c12 auto__marcas">
                <label className="cad-checkbox">
                  <input type="checkbox" checked={d.condutorESegurado} onChange={(e) => alterar({ condutorESegurado: e.target.checked })} /> O condutor principal é o próprio segurado
                </label>
              </div>
            </div>

            {!d.condutorESegurado && (
              <div className="cliente__grade cliente__grade--12 auto__condutor">
                <div className="cad-campo cliente__c6">
                  {r('cond-nome', 'Nome do condutor principal')}
                  <input id={`${id}-cond-nome`} value={d.condutorNome} onChange={(e) => alterar({ condutorNome: e.target.value })} maxLength={150} />
                </div>
                <div className="cad-campo cliente__c3">
                  {r('cond-cpf', 'CPF')}
                  <input id={`${id}-cond-cpf`} value={d.condutorCpf} onChange={(e) => alterar({ condutorCpf: mascaraCpf(e.target.value) })} inputMode="numeric" placeholder="000.000.000-00" />
                </div>
                <div className="cad-campo cliente__c3">
                  {r('cond-nasc', 'Nascimento')}
                  <input id={`${id}-cond-nasc`} type="date" value={d.condutorNascimento} onChange={(e) => alterar({ condutorNascimento: e.target.value })} />
                </div>
                <div className="cad-campo cliente__c3">
                  {r('cond-sexo', 'Sexo')}
                  <select id={`${id}-cond-sexo`} value={d.condutorSexo} onChange={(e) => alterar({ condutorSexo: e.target.value })}>
                    <option value="">—</option>
                    <option value="feminino">Feminino</option>
                    <option value="masculino">Masculino</option>
                  </select>
                </div>
                <div className="cad-campo cliente__c3">
                  {r('cond-ec', 'Estado civil')}
                  <select id={`${id}-cond-ec`} value={d.condutorEstadoCivil} onChange={(e) => alterar({ condutorEstadoCivil: e.target.value })}>
                    <option value="">—</option>
                    <option value="solteiro">Solteiro(a)</option>
                    <option value="casado">Casado(a)</option>
                    <option value="uniao_estavel">União estável</option>
                    <option value="divorciado">Divorciado(a)</option>
                    <option value="viuvo">Viúvo(a)</option>
                  </select>
                </div>
              </div>
            )}

            {/* Outros condutores (usuário, 24/11/2026: "se tiver condutor ou mais de um condutor... deve ser
                possível cadastrar outros condutores"). "Condutor 18–25 = Sim" já abre o primeiro. */}
            <div className="auto__condutores">
              <div className="auto__condutores-titulo">
                <span>Outros condutores</span>
                {d.jovemCondutor === true && !d.condutores.some((c) => {
                  const i = idade(c.nascimento);
                  return i !== null && i >= 18 && i <= 25;
                }) && <small className="auto__aviso">Informe o condutor de 18 a 25 anos (com o nascimento).</small>}
              </div>
              {d.condutores.length === 0 && <p className="texto-discreto auto__vazio">Só o condutor principal dirige o veículo.</p>}
              {d.condutores.map((c, i) => {
                const mudar = (p: Partial<Condutor>) => alterar({ condutores: d.condutores.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                const anos = idade(c.nascimento);
                return (
                  <div key={i} className="auto__condutor-linha" role="group" aria-label={`Condutor ${i + 1}`}>
                    <label>
                      <span>Nome</span>
                      <input value={c.nome} onChange={(e) => mudar({ nome: e.target.value })} maxLength={150} />
                    </label>
                    <label>
                      <span>CPF</span>
                      <input value={c.cpf} onChange={(e) => mudar({ cpf: mascaraCpf(e.target.value) })} inputMode="numeric" placeholder="000.000.000-00" />
                    </label>
                    <label>
                      <span>Nascimento{anos !== null && anos >= 0 ? ` · ${anos} anos` : ''}</span>
                      <input type="date" value={c.nascimento} onChange={(e) => mudar({ nascimento: e.target.value })} />
                    </label>
                    <label>
                      <span>Sexo</span>
                      <select value={c.sexo} onChange={(e) => mudar({ sexo: e.target.value })}>
                        <option value="">—</option>
                        <option value="feminino">Feminino</option>
                        <option value="masculino">Masculino</option>
                      </select>
                    </label>
                    <label>
                      <span>Estado civil</span>
                      <select value={c.estadoCivil} onChange={(e) => mudar({ estadoCivil: e.target.value })}>
                        <option value="">—</option>
                        <option value="solteiro">Solteiro(a)</option>
                        <option value="casado">Casado(a)</option>
                        <option value="uniao_estavel">União estável</option>
                        <option value="divorciado">Divorciado(a)</option>
                        <option value="viuvo">Viúvo(a)</option>
                      </select>
                    </label>
                    <label>
                      <span>Relação</span>
                      <select value={c.relacao} onChange={(e) => mudar({ relacao: e.target.value })}>
                        <option value="">—</option>
                        <option value="filho">Filho(a)</option>
                        <option value="conjuge">Cônjuge</option>
                        <option value="pai_mae">Pai / mãe</option>
                        <option value="irmao">Irmão(ã)</option>
                        <option value="outro">Outro</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="auto__remover"
                      aria-label={`Remover condutor ${i + 1}`}
                      title="Remover condutor"
                      onClick={() => alterar({ condutores: d.condutores.filter((_, j) => j !== i) })}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              {d.condutores.length < 10 && (
                <button type="button" className="botao botao--discreto auto__incluir" onClick={() => alterar({ condutores: [...d.condutores, { ...CONDUTOR_VAZIO }] })}>
                  + Incluir condutor
                </button>
              )}
            </div>
          </section>
          )}
        </fieldset>
      </div>

      <div className="cliente__rodape">
        {erro && (
          <p className="alerta alerta--erro cliente__erro" role="alert">
            {erro}
          </p>
        )}
        {ok && (
          <p className="alerta alerta--sucesso cliente__erro" role="status">
            {ok}
          </p>
        )}
        {rodape(salvar, salvando)}
      </div>
    </div>
  );
}
