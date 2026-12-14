'use client';

import { useEffect, useId, useState } from 'react';

import { ValoresCotacao } from '@/components/clientes/ValoresCotacao';
import { DadosAuto } from '@/components/cotacoes/DadosAuto';
import { api } from '@/lib/api-cliente';

/**
 * Janela da cotação (usuário, 09/11/2026): quando o ramo pede dados do
 * veículo (Auto), ganha as abas "Veículo" e "Perfil de uso" (separadas em 24/11/2026) antes de "Valores". Usada
 * no quadro de cotações, na Nova cotação e depois de salvar o cliente.
 * Começa no veículo enquanto ele não foi preenchido; depois, nos valores.
 */

interface Cabecalho {
  id: number;
  ramo: { nome: string; dados_veiculo: boolean };
}

export function CotacaoDetalhe({
  ids,
  aviso,
  aoConcluir,
  rotuloConcluir = 'Concluir',
  salvarAoConcluir = false,
}: {
  ids: number[];
  aviso?: React.ReactNode;
  aoConcluir: () => void;
  rotuloConcluir?: string;
  /** Finalizar: salva os valores antes de concluir */
  salvarAoConcluir?: boolean;
}): React.JSX.Element {
  const id = useId();
  const [autos, setAutos] = useState<{ id: number; ramo: string }[] | null>(null);
  const [aba, setAba] = useState<string>('valores');
  const [versaoVeiculo, setVersaoVeiculo] = useState(0);
  const chave = ids.join(',');

  useEffect(() => {
    let cancelado = false;
    Promise.all(chave.split(',').map((i) => api<Cabecalho>(`/api/cotacoes/${i}`)))
      .then(async (cs) => {
        const lista = cs.filter((c) => c.ramo.dados_veiculo).map((c) => ({ id: c.id, ramo: c.ramo.nome }));
        // Primeira aba: o primeiro veículo ainda não preenchido; senão, os valores.
        const preenchidos = await Promise.all(lista.map((a) => api<{ dados: unknown }>(`/api/cotacoes/${a.id}/auto`).then((r) => r.dados !== null)));
        if (cancelado) return;
        setAutos(lista);
        const pendente = lista.find((_, i) => !preenchidos[i]);
        setAba(pendente ? `veiculo-${pendente.id}` : 'valores');
      })
      .catch(() => !cancelado && setAutos([]));
    return () => {
      cancelado = true;
    };
  }, [chave]);

  if (!autos) return <p className="texto-discreto cliente__carregando">Carregando…</p>;
  if (autos.length === 0)
    return <ValoresCotacao ids={ids} aviso={aviso} aoConcluir={aoConcluir} rotuloConcluir={rotuloConcluir} salvarAoConcluir={salvarAoConcluir} />;

  // Abas (usuário, 24/11/2026): 1 Veículo → 2 Perfil de uso → 3 Seguradoras e valores.
  const varios = autos.length > 1;
  const abas = [
    ...autos.flatMap((a) => [
      { chave: `veiculo-${a.id}`, rotulo: varios ? `Veículo · nº ${a.id}` : 'Veículo' },
      { chave: `perfil-${a.id}`, rotulo: varios ? `Perfil de uso · nº ${a.id}` : 'Perfil de uso' },
    ]),
    { chave: 'valores', rotulo: 'Seguradoras e valores' },
  ];

  return (
    <div className="cliente">
      <div className="cliente__abas" role="tablist" aria-label="Partes da cotação">
        {abas.map((a, i) => (
          <button
            key={a.chave}
            type="button"
            role="tab"
            id={`${id}-t-${a.chave}`}
            aria-controls={`${id}-p-${a.chave}`}
            aria-selected={aba === a.chave}
            className={`cliente__aba${aba === a.chave ? ' cliente__aba--ativa' : ''}`}
            onClick={() => setAba(a.chave)}
          >
            <span className="cliente__aba-numero" aria-hidden="true">
              {i + 1}
            </span>
            {a.rotulo}
          </button>
        ))}
      </div>
      {autos.map((a) => {
        // Um formulário por veículo, mostrado nas abas Veículo e Perfil de uso (o estado é o mesmo).
        const parte = aba === `perfil-${a.id}` ? 'perfil' : 'veiculo';
        const visivel = aba === `veiculo-${a.id}` || aba === `perfil-${a.id}`;
        return (
          <div key={a.id} className="cotacao-detalhe__painel" role="tabpanel" id={`${id}-p-${parte}-${a.id}`} hidden={!visivel}>
            <DadosAuto
              cotacaoId={a.id}
              parte={parte}
              rodape={(salvarVeiculo, salvando) => {
                const salvar = () =>
                  salvarVeiculo().then((ok) => {
                    if (ok) setVersaoVeiculo((v) => v + 1);
                    return ok;
                  });
                return (
                  <div className="cad-acoes-form">
                    <span className="cad-acoes-form__dica">
                      {parte === 'veiculo'
                        ? 'Placa ou chassi e a tabela FIPE: o veículo que as seguradoras pedem para cotar.'
                        : 'Onde o veículo dorme, como é usado e quem dirige.'}
                    </span>
                    <button type="button" className="botao botao--discreto" onClick={aoConcluir} disabled={salvando}>
                      {rotuloConcluir}
                    </button>
                    <button type="button" className="botao botao--discreto" onClick={() => void salvar()} disabled={salvando}>
                      {salvando ? 'Salvando…' : 'Salvar'}
                    </button>
                    <button
                      type="button"
                      className="botao botao--primario"
                      disabled={salvando}
                      onClick={() =>
                        void salvar().then((ok) => {
                          if (ok) setAba(parte === 'veiculo' ? `perfil-${a.id}` : 'valores');
                        })
                      }
                    >
                      {parte === 'veiculo' ? 'Salvar e ir para o perfil de uso' : 'Salvar e ir para os valores'}
                    </button>
                  </div>
                );
              }}
            />
          </div>
        );
      })}
      <div className="cotacao-detalhe__painel" role="tabpanel" id={`${id}-p-valores`} hidden={aba !== 'valores'}>
        <ValoresCotacao
          ids={ids}
          aviso={aviso}
          aoConcluir={aoConcluir}
          rotuloConcluir={rotuloConcluir}
          salvarAoConcluir={salvarAoConcluir}
          aoEditarVeiculo={(i) => setAba(`veiculo-${i}`)}
          versaoVeiculo={versaoVeiculo}
        />
      </div>
    </div>
  );
}
