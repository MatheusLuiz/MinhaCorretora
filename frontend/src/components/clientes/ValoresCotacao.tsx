'use client';

import { ABERTA } from './valores-cotacao-dados';
import { type PropsValoresCotacao, useValoresCotacao } from './use-valores-cotacao';
import { CartaoCotacao } from './cartao-cotacao';

/**
 * Valores da cotação (usuário, 09/11/2026 — refeito na mesma data: "o layout
 * dessa parte de cotação não está bom").
 *
 * À esquerda, o resumo conforme o ramo/tipo:
 *  - Renovação: a apólice atual (seguradora, vencimento, prêmio, produtor);
 *  - Ramo com veículo (Auto): o veículo e o perfil preenchidos;
 *  - Produtores: quem produz e a % de cada um na comissão (soma 100%).
 * À direita, as seguradoras: comissão % escolhida no cálculo, prêmio líquido,
 * prêmio total, franquia (Auto) ou importância segurada (demais ramos),
 * comissão em R$, situação e observação. No topo, SEMPRE as 3 melhores
 * (menor prêmio total entre as cotadas); na renovação, comparadas ao atual.
 * A divisão da comissão entre os produtores segue a linha em foco (de
 * início, a 1ª colocada).
 */

export function ValoresCotacao(props: PropsValoresCotacao): React.JSX.Element {
  const v = useValoresCotacao(props);
  const { aviso, aoConcluir, rotuloConcluir, salvarAoConcluir, cotacoes, erro, ok, salvando, salvar } = v;
  return (
    <div className="valores">
      <div className="valores__corpo">
        {aviso}
        {!cotacoes && !erro && <p className="texto-discreto">Carregando a cotação…</p>}
        {cotacoes?.map((c) => (
          <CartaoCotacao key={c.id} c={c} v={v} />
        ))}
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
        <div className="cad-acoes-form">
          <span className="cad-acoes-form__dica">
            3 melhores: menor prêmio total. Comissão = prêmio líquido × (comissão − co-corretor) %. ▾ abre forma de recebimento, co-corretor e agenciamento.
          </span>
          <button
            type="button"
            className={salvarAoConcluir ? 'botao botao--primario' : 'botao botao--discreto'}
            onClick={async () => {
              if (salvarAoConcluir && cotacoes?.some((c) => ABERTA(c.status)) && !(await salvar())) return;
              aoConcluir();
            }}
            disabled={salvando}
          >
            {rotuloConcluir}
          </button>
          <button
            type="button"
            className={salvarAoConcluir ? 'botao botao--discreto' : 'botao botao--primario'}
            onClick={() => void salvar()}
            disabled={salvando || !cotacoes}
          >
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}
