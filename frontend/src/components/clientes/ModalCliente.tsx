'use client';

import { CotacaoDetalhe } from '@/components/cotacoes/CotacaoDetalhe';
import { Icone, type NomeIcone } from '@/components/Icone';
import { Modal } from '@/components/Modal';
import { DestaqueCliente, OcorrenciasCliente } from '@/components/clientes/OcorrenciasCliente';
import { AbaApolices, AbaAtendimento, AbaFinanceiro, SecaoCotacoes, SecaoSinistros, filtrosDeApolice, type Ficha } from '@/components/clientes/FichaCliente';
import { api } from '@/lib/api-cliente';
import { DetalheApolice, SecaoPendentes, pendentesDoCliente } from '@/components/clientes/DetalheApolice';
import { PASSOS, ULTIMO, ABA_ATENDIMENTO, GRUPOS_FICHA, ICONE_CADASTRO, type ItemLateral } from './cliente-dados';
import { type Props, useClienteModal } from './use-cliente-modal';
import { PainelCotacao } from './painel-cotacao';
import { PainelEndereco } from './painel-endereco';
import { PainelContato } from './painel-contato';
import { PainelIdentificacao } from './painel-identificacao';

/**
 * Modal de cadastro de cliente (Clientes › Novo cliente).
 *
 * Fluxo: o CPF/CNPJ vem primeiro — ao completar, o sistema diz se já é
 * cliente e consulta o documento (CNPJ preenche razão social, contato e
 * endereço). O CEP preenche o endereço pela base ou pela API, conforme a
 * variável de controle; se não achar, estado/município/rua são digitados.
 * Com `clienteId` a mesma modal edita (documento fica travado).
 *
 * Abas em passo a passo (usuário, 06/11/2026): Identificação › Contato ›
 * Endereço › Cotação (abre uma cotação por ramo, do usuário logado). "Próximo" só avança com a aba atual válida; clicar numa
 * aba à frente valida as do caminho. Na edição, Salvar fica em todas as abas.
 *
 * Layout (usuário, 09/11/2026): abas divididas em seções; o responsável da PJ
 * fica em Contato; Endereço mostra "como vai ficar"; Ramos tem busca (sem
 * acento, nome ou descrição), filtro "Marcados" e tags para desmarcar. Enter
 * na busca não avança a etapa: com um único resultado, marca/desmarca ele.
 *
 * Usuário, 09/11/2026: os ramos só aparecem na aba Cotação (não há mais aba
 * Ramos). A aba Endereço fica só com o CEP validando rua, bairro e cidade: está
 * cotando, não precisa do número do imóvel. Número e complemento saíram da
 * TELA, mas continuam no banco (o que já estava gravado é mantido ao salvar).
 *
 * Modo cotação (usuário, 09/11/2026: "quando abre a tela de cotação ele deve
 * pesquisar os dados do cliente como se fosse um cadastro"): é a "+ Nova
 * cotação" da tela Cotações. Mesmas abas — Identificação › Contato ›
 * Endereço › Ramos a cotar. O CPF/CNPJ vem primeiro: cliente já cadastrado
 * tem os dados CARREGADOS (confere/corrige contato e endereço e segue);
 * cliente novo é consultado e cadastrado como no Novo cliente. Exige ao menos
 * uma cotação aberta e, ao salvar, segue para a cotação (valores).
 *
 * Valores (usuário, 09/11/2026): salvar com cotação nova abre a tela de
 * valores de cada seguradora, com as 3 melhores (ValoresCotacao). As
 * cotações em andamento também têm o botão "Valores" na aba Cotação.
 */

// ─────────── componente ───────────

export function ModalCliente(props: Props): React.JSX.Element {
  const c = useClienteModal(props);
  const {
    aberto,
    clienteId,
    id,
    router,
    opcoes,
    dados,
    docBloqueia,
    marcacoes,
    setMarcacoes,
    apolicesCli,
    erro,
    salvando,
    carregando,
    salvo,
    pendenciaDe,
    passo,
    setPasso,
    ficha,
    setFicha,
    permissaoPessoa,
    valores,
    setValores,
    cotarAqui,
    cotando,
    alvoId,
    editando,
    passoAPasso,
    fichaCli,
    abas,
    ultimaAba,
    filtroApolice,
    setFiltroApolice,
    secaoAtd,
    setSecaoAtd,
    secaoFin,
    setSecaoFin,
    apoliceAberta,
    setApoliceAberta,
    cotacaoAberta,
    setCotacaoAberta,
    paineisRef,
    financeiro,
    fechar,
    problemaDoPasso,
    irPara,
    semCotacao,
    iniciarCotacao,
    voltarAFicha,
    enviar,
    cadastrarOutro,
    titulo,
    descricao,
  } = c;
  if (valores) {
    // Finalizar (usuário, 11/11/2026): salva os valores e abre Cotações com esta cotação aberta
    // (coluna "Em cotação" do quadro). "Voltar ao cliente" só volta.
    const concluir = () => {
      if (valores.depois === 'voltar') return setValores(null);
      const cotacaoId = valores.ids[0];
      fechar();
      if (cotacaoId) router.push(`/cotacoes?cotacao=${cotacaoId}`);
    };
    return (
      <Modal
        aberto={aberto}
        aoFechar={fechar}
        titulo="Cotação"
        descricao={`${valores.cliente?.nome ?? dados.nome} · veículo e valores das seguradoras`}
        tamanho="largo"
        alturaFixa
      >
        <CotacaoDetalhe
          ids={valores.ids}
          rotuloConcluir={valores.depois === 'voltar' ? 'Voltar ao cliente' : 'Finalizar'}
          salvarAoConcluir={valores.depois !== 'voltar'}
          aoConcluir={concluir}
          aviso={
            valores.depois !== 'voltar' && (
              <p className="alerta alerta--sucesso" role="status">
                Cliente <strong>{valores.cliente?.nome}</strong> salvo e{' '}
                {valores.ids.length === 1 ? 'cotação aberta' : `${valores.ids.length} cotações abertas`}. Agora informe o valor de cada seguradora.
              </p>
            )
          }
        />
      </Modal>
    );
  }

  if (salvo) {
    return (
      <Modal aberto={aberto} aoFechar={fechar} titulo={titulo} tamanho="pequeno">
        <div className="cad-form">
          <p className="alerta alerta--sucesso" role="status">
            Cliente <strong>{salvo.nome}</strong> {editando || cotando ? 'salvo' : 'cadastrado'} (nº {salvo.id}).
          </p>
          {pendenciaDe !== null && (
            <p className="alerta alerta--aviso" role="note">
              {pendenciaDe} não abre cotação: as informações foram para <strong>Pendências de importação</strong>, no quadro do administrativo. A pendência sai
              sozinha quando a apólice chegar pela importação.
            </p>
          )}
          <div className="cad-acoes-form">
            <button type="button" className="botao botao--discreto" onClick={cadastrarOutro}>
              Cadastrar outro
            </button>
            <button type="button" className="botao botao--primario" onClick={fechar} autoFocus>
              Fechar
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const en = dados.endereco;

  // Ficha: grupo aberto e as seções dele no menu lateral (com contagem; ⚠ no Cadastro se falta obrigatório).
  const grupoAtual = GRUPOS_FICHA.find((g) => g.passos.includes(passo)) ?? GRUPOS_FICHA[0]!;
  const itensLaterais: ItemLateral[] = !fichaCli
    ? []
    : grupoAtual.chave === 'cadastro'
      ? PASSOS.slice(0, 3).map((p, i) => ({
          chave: p.chave,
          rotulo: p.rotulo,
          icone: ICONE_CADASTRO[i],
          alerta: problemaDoPasso(i),
          ativo: passo === i,
          ir: () => irPara(i),
        }))
      : grupoAtual.chave === 'apolices' && filtroApolice === 'cotacoes' && cotacaoAberta !== null && ficha && apoliceAberta === null
        ? // Cotação aberta: o menu vira a lista das cotações do cliente (14/12/2026)
          [
            { chave: 'voltar', rotulo: 'Todas as cotações', voltar: true, ativo: false, ir: () => setCotacaoAberta(null) },
            ...ficha.cotacoes.map((x) => ({
              chave: `cot${x.id}`,
              rotulo: `Cotação nº ${x.id}`,
              sub: `${x.ramo}${x.data ? ` · ${x.data.split('-').reverse().join('/')}` : ''}`,
              marca: x.apolices.length || x.status === 'Fechada' ? 'ok' : x.status === 'Perdida' ? 'critico' : 'atencao',
              ativo: x.id === cotacaoAberta,
              ir: () => setCotacaoAberta(x.id),
            })),
          ]
        : grupoAtual.chave === 'apolices' && apoliceAberta !== null && ficha
          ? // Apólice aberta: o menu vira a lista das apólices do cliente (trocar de uma para outra)
            [
              { chave: 'voltar', rotulo: 'Todos os seguros', voltar: true, ativo: false, ir: () => setApoliceAberta(null) },
              ...ficha.apolices.map((a) => ({
                chave: `ap${a.id}`,
                rotulo: a.numero ?? 'sem número',
                sub: `${a.seguradora} · ${a.ramo}`,
                marca: /^cancel/i.test(a.status) ? 'critico' : a.efeito === 'vigente' ? 'ok' : a.efeito === 'pendente' ? 'atencao' : 'tranquilo',
                ativo: a.id === apoliceAberta,
                ir: () => setApoliceAberta(a.id),
              })),
            ]
          : grupoAtual.chave === 'apolices'
            ? [
                ...filtrosDeApolice(ficha?.apolices ?? []).map((f) => ({
                  chave: f.chave,
                  rotulo: f.rotulo,
                  total: f.total,
                  ativo: filtroApolice === f.chave && apoliceAberta === null,
                  ir: () => {
                    setFiltroApolice(f.chave);
                    setApoliceAberta(null);
                    setCotacaoAberta(null);
                  },
                })),
                // Cotações feitas no cliente e qual virou apólice (usuário, 14/12/2026)
                {
                  chave: 'cotacoes',
                  rotulo: 'Cotações',
                  total: ficha?.cotacoes.length,
                  ativo: filtroApolice === 'cotacoes' && apoliceAberta === null,
                  ir: () => {
                    setFiltroApolice('cotacoes');
                    setApoliceAberta(null);
                    setCotacaoAberta(null);
                  },
                },
              ]
            : grupoAtual.chave === 'financeiro'
              ? [
                  {
                    chave: 'recebidas',
                    rotulo: 'Recebidas',
                    icone: 'comissoes' as NomeIcone,
                    total: financeiro.parcelas?.length,
                    ativo: secaoFin === 'recebidas',
                    ir: () => setSecaoFin('recebidas'),
                  },
                  {
                    chave: 'pendentes',
                    rotulo: 'Pendentes',
                    icone: 'renovacoes' as NomeIcone,
                    total:
                      ficha && financeiro.parcelas
                        ? (({ comissao, primeiroPagamento }) => comissao.length + primeiroPagamento.length)(pendentesDoCliente(ficha, financeiro.parcelas))
                        : undefined,
                    ativo: secaoFin === 'pendentes',
                    ir: () => setSecaoFin('pendentes'),
                  },
                ]
              : [
                  {
                    chave: 'historico',
                    rotulo: 'Histórico',
                    icone: 'atendimento' as NomeIcone,
                    total: ficha ? ficha.atendimentos.length + ficha.cotacoes.length : undefined,
                    ativo: secaoAtd === 'historico',
                    ir: () => setSecaoAtd('historico'),
                  },
                  {
                    chave: 'sinistros',
                    rotulo: 'Sinistros',
                    icone: 'sinistros' as NomeIcone,
                    total: ficha?.atendimentos.filter((a) => a.sinistro).length,
                    ativo: secaoAtd === 'sinistros',
                    ir: () => setSecaoAtd('sinistros'),
                  },
                  {
                    chave: 'ocorrencias',
                    rotulo: 'Ocorrências',
                    icone: 'auditoria' as NomeIcone,
                    total: marcacoes?.ocorrencias.length,
                    ativo: secaoAtd === 'ocorrencias',
                    ir: () => setSecaoAtd('ocorrencias'),
                  },
                ];

  return (
    <Modal aberto={aberto} aoFechar={fechar} titulo={titulo} descricao={descricao} tamanho="largo" alturaFixa>
      {carregando && !opcoes ? (
        <p className="texto-discreto cliente__carregando">Carregando…</p>
      ) : (
        // noValidate: a validação é nossa, por aba (a nativa travaria em campo de aba escondida).
        <form className={`cliente${fichaCli ? ' cliente--ficha' : ''}`} onSubmit={(e) => void enviar(e)} noValidate>
          {marcacoes && alvoId !== null && (
            <DestaqueCliente
              m={marcacoes}
              aoVerOcorrencias={() => {
                setPasso(fichaCli ? ABA_ATENDIMENTO : 0);
                if (fichaCli) setSecaoAtd('ocorrencias');
                setTimeout(() => document.getElementById(`ocorrencias-${alvoId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
              }}
            />
          )}
          {fichaCli ? (
            <div className="cliente__abas" role="tablist" aria-label="Ficha do cliente">
              {GRUPOS_FICHA.map((g) => (
                <button
                  key={g.chave}
                  type="button"
                  role="tab"
                  aria-selected={g === grupoAtual}
                  className={`cliente__aba${g === grupoAtual ? ' cliente__aba--ativa' : ''}`}
                  onClick={() => g !== grupoAtual && irPara(g.passos[0]!)}
                >
                  <Icone nome={g.icone} tamanho={16} className="cliente__aba-icone" />
                  {g.rotulo}
                </button>
              ))}
            </div>
          ) : (
            <div className="cliente__abas" role="tablist" aria-label="Etapas do cadastro">
              {abas.map((p, i) => (
                <button
                  key={p.chave}
                  type="button"
                  role="tab"
                  id={`${id}-t${i}`}
                  aria-controls={`${id}-p${i}`}
                  aria-selected={passo === i}
                  className={`cliente__aba${passo === i ? ' cliente__aba--ativa' : ''}${i < passo && !fichaCli && !problemaDoPasso(i) ? ' cliente__aba--feita' : ''}`}
                  onClick={() => irPara(i)}
                >
                  <span className="cliente__aba-numero" aria-hidden="true">
                    {i < passo && !problemaDoPasso(i) ? '✓' : i + 1}
                  </span>
                  {p.rotulo}
                </button>
              ))}
            </div>
          )}

          <div className="cliente__corpo">
            {fichaCli && (
              <nav className="ficha-nav" aria-label={grupoAtual.rotulo}>
                <div className="ficha-nav__titulo">{grupoAtual.rotulo}</div>
                {itensLaterais.map((it) => (
                  <button
                    key={it.chave}
                    type="button"
                    className={`ficha-nav__item${it.ativo ? ' ficha-nav__item--ativo' : ''}${it.voltar ? ' ficha-nav__item--voltar' : ''}`}
                    aria-current={it.ativo ? 'page' : undefined}
                    onClick={it.ir}
                  >
                    {it.voltar && <span aria-hidden="true">←</span>}
                    {it.icone && <Icone nome={it.icone} tamanho={15} className="ficha-nav__icone" />}
                    {it.marca && <span className={`ficha-nav__marca ficha-nav__marca--${it.marca}`} aria-hidden="true" />}
                    <span className="ficha-nav__rotulo">
                      {it.rotulo}
                      {it.sub && <small className="ficha-nav__sub">{it.sub}</small>}
                    </span>
                    {it.alerta && (
                      <span className="ficha-nav__alerta" title={it.alerta} aria-label={`Falta: ${it.alerta}`}>
                        !
                      </span>
                    )}
                    {it.total !== undefined && <span className="ficha-nav__total">{it.total}</span>}
                  </button>
                ))}
              </nav>
            )}
            <div className="cliente__paineis" ref={paineisRef}>
              {/* ─── 1. Identificação ─── */}
              <PainelIdentificacao c={c} />

              {/* ─── 2. Contato ─── */}
              <PainelContato c={c} />

              {/* ─── 3. Endereço ─── */}
              <PainelEndereco c={c} en={en} />

              {/* ─── 4. Cotação: tipo › um ramo › grupo + loja/PA (veículo) › produtor (não aparece na ficha) ─── */}
              {!fichaCli && <PainelCotacao c={c} />}

              {/* ─── Ficha do cliente cadastrado: Apólices, Financeiro, Atendimento (seção escolhida no menu lateral) ─── */}
              {fichaCli && clienteId !== null && (
                <>
                  <section className="cliente__painel" role="tabpanel" id={`${id}-p3`} hidden={passo !== 3}>
                    {apoliceAberta !== null && ficha?.apolices.some((a) => a.id === apoliceAberta) ? (
                      <DetalheApolice apolice={ficha.apolices.find((a) => a.id === apoliceAberta)!} parcelas={financeiro.parcelas} />
                    ) : filtroApolice === 'cotacoes' && cotacaoAberta !== null ? (
                      // O que foi feito na cotação: seguradoras, valores e situação (a mesma tela do quadro de Cotações)
                      <CotacaoDetalhe
                        key={cotacaoAberta}
                        ids={[cotacaoAberta]}
                        rotuloConcluir="Voltar às cotações"
                        aoConcluir={() => {
                          setCotacaoAberta(null);
                          api<Ficha>(`/api/clientes/${clienteId}/ficha`)
                            .then(setFicha)
                            .catch(() => undefined);
                        }}
                      />
                    ) : filtroApolice === 'cotacoes' ? (
                      <SecaoCotacoes ficha={ficha} aoAbrir={setApoliceAberta} aoAbrirCotacao={setCotacaoAberta} />
                    ) : (
                      <AbaApolices
                        ficha={ficha}
                        filtro={filtroApolice}
                        aoNovaCotacao={opcoes?.podeCotar ? iniciarCotacao : undefined}
                        aoAbrir={setApoliceAberta}
                      />
                    )}
                  </section>
                  <section className="cliente__painel" role="tabpanel" id={`${id}-p4`} hidden={passo !== 4}>
                    {secaoFin === 'recebidas' ? (
                      <AbaFinanceiro parcelas={financeiro.parcelas} erro={financeiro.erro} />
                    ) : (
                      <SecaoPendentes
                        ficha={ficha}
                        parcelas={financeiro.parcelas}
                        aoAbrir={(apoliceId) => {
                          setApoliceAberta(apoliceId);
                          setPasso(3);
                        }}
                      />
                    )}
                  </section>
                  <section className="cliente__painel" role="tabpanel" id={`${id}-p5`} hidden={passo !== 5}>
                    {secaoAtd === 'historico' && (
                      <AbaAtendimento clienteId={clienteId} ficha={ficha} aoMudar={setFicha} podeRegistrar={!!permissaoPessoa?.editar} />
                    )}
                    {secaoAtd === 'sinistros' && <SecaoSinistros ficha={ficha} />}
                    {secaoAtd === 'ocorrencias' &&
                      (marcacoes ? (
                        <OcorrenciasCliente clienteId={clienteId} m={marcacoes} apolices={apolicesCli} aoMudar={setMarcacoes} />
                      ) : (
                        <p className="texto-discreto">Carregando…</p>
                      ))}
                  </section>
                </>
              )}
            </div>
          </div>

          <div className="cliente__rodape">
            {erro && (
              <p className="alerta alerta--erro cliente__erro" role="alert" aria-live="assertive">
                {erro}
              </p>
            )}
            <div className="cad-acoes-form">
              <span className="cad-acoes-form__dica">
                {fichaCli ? '' : `Etapa ${passo + 1} de ${abas.length} · `}
                <span className="cad-campo__obrigatorio">*</span> obrigatório
              </span>
              <button type="button" className="botao botao--discreto" onClick={fechar} disabled={salvando}>
                Cancelar
              </button>
              {cotarAqui && (
                <button type="button" className="botao botao--discreto" onClick={voltarAFicha} disabled={salvando}>
                  Voltar à ficha
                </button>
              )}
              {passo > 0 && !fichaCli && !cotarAqui && (
                <button type="button" className="botao botao--discreto" onClick={() => irPara(passo - 1)} disabled={salvando}>
                  Voltar
                </button>
              )}
              {passo < ultimaAba && !fichaCli && (
                // No cadastro novo, Próximo é o submit: Enter num campo avança (enviar() decide).
                <button
                  type={passoAPasso ? 'submit' : 'button'}
                  className={`botao ${passoAPasso ? 'botao--primario' : 'botao--discreto'}`}
                  onClick={passoAPasso ? undefined : () => irPara(passo + 1)}
                  disabled={salvando}
                >
                  Próximo
                </button>
              )}
              {(!passoAPasso || passo === ULTIMO) && (
                <button type="submit" className="botao botao--primario" disabled={salvando || docBloqueia || carregando}>
                  {salvando ? 'Salvando…' : semCotacao ? 'Salvar e enviar p/ importação' : cotando ? 'Salvar e abrir cotação' : 'Salvar'}
                </button>
              )}
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
