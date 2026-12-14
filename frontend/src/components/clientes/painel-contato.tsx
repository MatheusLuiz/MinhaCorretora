'use client';

/** Janela do cliente, etapa Contato: telefones e e-mails. */
import { TIPOS_TELEFONE, mascaraTelefone } from './cliente-dados';
import type { ContextoModalCliente } from './use-cliente-modal';

export function PainelContato({ c }: { c: ContextoModalCliente }): React.JSX.Element {
  const { id, dados, passo, novoItem, setNovoItem, tipo, definir, alterarTelefone, removerTelefone, alterarEmail, removerEmail, rotulo } = c;
  return (
    <section className="cliente__painel" role="tabpanel" id={`${id}-p1`} aria-labelledby={`${id}-t1`} hidden={passo !== 1}>
      {tipo === 'PJ' && (
        <div className="cliente__secao">
          <h3 className="cliente__secao-titulo">Pessoa de contato</h3>
          <div className="cliente__grade">
            <div className="cad-campo cliente__span2">
              {rotulo('responsavel', 'Responsável na empresa')}
              <input
                id={`${id}-responsavel`}
                value={dados.responsavel}
                onChange={(e) => definir('responsavel', e.target.value)}
                maxLength={150}
                placeholder="Com quem falar (nome e cargo)"
              />
            </div>
          </div>
        </div>
      )}

      <div className="cliente__secao">
        <div className="cliente__secao-cabeca">
          <h3 className="cliente__secao-titulo">
            Telefones
            <span className="cad-campo__obrigatorio" aria-hidden="true">
              {' '}
              *
            </span>{' '}
            <span className="cliente__qtd">{dados.telefones.length}</span>
          </h3>
          <button
            type="button"
            className="botao botao--discreto cliente__adicionar"
            onClick={() => {
              setNovoItem('tel');
              definir('telefones', [...dados.telefones, { tipo: 'celular', numero: '', whatsapp: false, principal: dados.telefones.length === 0 }]);
            }}
          >
            + Adicionar telefone
          </button>
        </div>
        {dados.telefones.length === 0 ? (
          <p className="cliente__vazio">Nenhum telefone. Use “+ Adicionar telefone”.</p>
        ) : (
          <ul className="cliente__itens">
            {dados.telefones.map((t, i) => (
              <li className={`cliente__item${t.principal ? ' cliente__item--principal' : ''}`} key={i}>
                <select aria-label={`Tipo do telefone ${i + 1}`} value={t.tipo} onChange={(e) => alterarTelefone(i, { tipo: e.target.value })}>
                  {TIPOS_TELEFONE.map(([v, r]) => (
                    <option key={v} value={v}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={`Telefone ${i + 1}`}
                  value={t.numero}
                  onChange={(e) => alterarTelefone(i, { numero: mascaraTelefone(e.target.value) })}
                  inputMode="tel"
                  placeholder="(00) 00000-0000"
                  autoComplete="off"
                  autoFocus={novoItem === 'tel' && i === dados.telefones.length - 1}
                />
                <label className={`cliente__chip${t.whatsapp ? ' cliente__chip--whats' : ''}`} title="Este número tem WhatsApp">
                  <input type="checkbox" checked={t.whatsapp} onChange={(e) => alterarTelefone(i, { whatsapp: e.target.checked })} />
                  WhatsApp
                </label>
                <label className={`cliente__chip${t.principal ? ' cliente__chip--principal' : ''}`} title="Telefone principal (o primeiro a ser usado)">
                  <input type="radio" name={`${id}-tel-principal`} checked={t.principal} onChange={() => alterarTelefone(i, { principal: true })} />
                  {t.principal ? '★ Principal' : 'Principal'}
                </label>
                <button type="button" className="cliente__remover" onClick={() => removerTelefone(i)} aria-label={`Remover telefone ${i + 1}`} title="Remover">
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="cliente__secao">
        <div className="cliente__secao-cabeca">
          <h3 className="cliente__secao-titulo">
            E-mails <span className="cliente__qtd">{dados.emails.length}</span>
          </h3>
          <button
            type="button"
            className="botao botao--discreto cliente__adicionar"
            onClick={() => {
              setNovoItem('email');
              definir('emails', [...dados.emails, { email: '', principal: dados.emails.length === 0 }]);
            }}
          >
            + Adicionar e-mail
          </button>
        </div>
        {dados.emails.length === 0 ? (
          <p className="cliente__vazio">Nenhum e-mail. Use “+ Adicionar e-mail”.</p>
        ) : (
          <ul className="cliente__itens">
            {dados.emails.map((m, i) => (
              <li className={`cliente__item cliente__item--email${m.principal ? ' cliente__item--principal' : ''}`} key={i}>
                <input
                  aria-label={`E-mail ${i + 1}`}
                  type="email"
                  value={m.email}
                  onChange={(e) => alterarEmail(i, { email: e.target.value })}
                  placeholder="nome@exemplo.com.br"
                  autoComplete="off"
                  maxLength={200}
                  autoFocus={novoItem === 'email' && i === dados.emails.length - 1}
                />
                <label className={`cliente__chip${m.principal ? ' cliente__chip--principal' : ''}`} title="E-mail principal (o primeiro a ser usado)">
                  <input type="radio" name={`${id}-email-principal`} checked={m.principal} onChange={() => alterarEmail(i, { principal: true })} />
                  {m.principal ? '★ Principal' : 'Principal'}
                </label>
                <button type="button" className="cliente__remover" onClick={() => removerEmail(i)} aria-label={`Remover e-mail ${i + 1}`} title="Remover">
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
