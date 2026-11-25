'use client';

import { MenuUsuario, type UsuarioDoMenu } from '@/components/MenuUsuario';
import { useTitulo } from '@/components/Titulo';

/**
 * Barra superior (modelo do projeto antigo).
 *
 * Fica dentro da coluna de conteúdo, não por cima da sidebar: começa onde a
 * barra lateral termina e não desliza quando ela expande. À esquerda, o título
 * da tela aberta; à direita, longe da navegação, o menu do usuário.
 */
export function Topbar({ usuario }: { usuario: UsuarioDoMenu }): React.JSX.Element {
  const { atual } = useTitulo();

  return (
    <header className="topbar">
      <div className="topbar__titulo">
        {atual && (
          <>
            <h1>{atual.titulo}</h1>
            {atual.descricao && <p title={atual.descricao}>{atual.descricao}</p>}
          </>
        )}
      </div>

      <MenuUsuario usuario={usuario} />
    </header>
  );
}
