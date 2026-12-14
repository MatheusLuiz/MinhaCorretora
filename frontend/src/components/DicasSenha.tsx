import { REGRAS_SENHA } from '@/lib/regra-senha';

/** Dicas da senha, marcadas conforme a pessoa digita (regra obrigatória: ver lib/regra-senha.ts). */
export function DicasSenha({ senha, id }: { senha: string; id?: string }): React.JSX.Element {
  return (
    <ul className="dicas-senha" id={id} aria-label="A senha precisa ter">
      {REGRAS_SENHA.map((r) => {
        const ok = r.ok(senha);
        return (
          <li key={r.rotulo} className={ok ? 'dicas-senha__item dicas-senha__item--ok' : 'dicas-senha__item'}>
            <span aria-hidden="true">{ok ? '✓' : '•'}</span> {r.rotulo}
            <span className="visualmente-oculto">{ok ? ' (atendido)' : ' (falta)'}</span>
          </li>
        );
      })}
    </ul>
  );
}
