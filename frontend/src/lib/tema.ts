/** O que fica gravado. `'sistema'` = a pessoa ainda não escolheu. */
export type Tema = 'claro' | 'escuro' | 'rosa' | 'sistema';

/** Os temas que aparecem para escolha (o seletor do menu do usuário). */
export type TemaVisivel = Exclude<Tema, 'sistema'>;

/**
 * A MESMA chave lida pelo script inline de `index.html`.
 *
 * Aquele script aplica o tema antes da primeira pintura, para não haver
 * lampejo branco em quem escolheu escuro. Ele não consegue importar daqui —
 * roda antes do bundle —, então a chave (e os valores aceitos) estão escritos
 * nos dois lugares. Mudar um sem o outro reproduz o bug que já aconteceu:
 * grava de um lado, lê do outro, e a tela volta ao tema do sistema.
 */
const CHAVE = 'minhacorretora:tema';

const TEMAS: readonly TemaVisivel[] = ['claro', 'escuro', 'rosa'];

/**
 * Tema da interface.
 *
 * `'sistema'` faz a tela acompanhar o modo do Windows; os outros são escolha
 * explícita e vencem o sistema. O ROSA (02/10/2026, pedido do usuário) é o
 * tema CLARO com outra paleta — `data-theme="light"` + `data-paleta="rosa"` —
 * e não um terceiro `data-theme`: as regras de modo escuro do CSS valem para
 * "todo data-theme que não seja light", e um `data-theme="rosa"` num Windows
 * escuro ficaria escuro.
 *
 * Todo acesso ao `localStorage` é protegido: em janela anônima ou com dados de
 * site bloqueados ele LANÇA em vez de devolver vazio, e uma exceção aqui
 * derrubaria a aplicação antes de renderizar qualquer coisa.
 */
export function lerTema(): Tema {
  try {
    const guardado = localStorage.getItem(CHAVE);
    if ((TEMAS as readonly string[]).includes(guardado ?? '')) return guardado as TemaVisivel;
  } catch {
    /* localStorage indisponível — cai no padrão */
  }

  return 'sistema';
}

export function gravarTema(tema: Tema): void {
  try {
    if (tema === 'sistema') localStorage.removeItem(CHAVE);
    else localStorage.setItem(CHAVE, tema);
  } catch {
    /* sem persistência; a escolha vale só nesta aba */
  }
}

/** O que o sistema operacional pede agora. */
export function sistemaPrefereEscuro(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

/**
 * O tema que está valendo na tela — é o que o seletor precisa marcar.
 *
 * Sem resolver `'sistema'` para o valor real, o seletor marcaria "claro" num
 * Windows em modo escuro, contradizendo a tela atrás dele.
 */
export function temaEfetivo(): TemaVisivel {
  const guardado = lerTema();
  if (guardado !== 'sistema') return guardado;
  return sistemaPrefereEscuro() ? 'escuro' : 'claro';
}

/**
 * Aplica o tema no `<html>`.
 *
 * `'sistema'` REMOVE o atributo em vez de calcular claro/escuro e fixá-lo. A
 * diferença aparece quando o Windows muda de tema com a página aberta: sem
 * atributo, o CSS acompanha sozinho pelo media query; com um valor fixo, a
 * página ficaria presa no tema de quando foi carregada.
 */
export function aplicarTema(tema: Tema): void {
  const raiz = document.documentElement;

  if (tema === 'sistema') raiz.removeAttribute('data-theme');
  else raiz.setAttribute('data-theme', tema === 'escuro' ? 'dark' : 'light');

  if (tema === 'rosa') raiz.setAttribute('data-paleta', 'rosa');
  else raiz.removeAttribute('data-paleta');
}

/**
 * Observa a mudança de tema do sistema operacional.
 *
 * Só interessa enquanto a pessoa não escolheu: com escolha explícita, o Windows
 * mudar de tema não deve mexer na tela dela.
 */
export function observarTemaDoSistema(aoMudar: () => void): () => void {
  try {
    const consulta = window.matchMedia('(prefers-color-scheme: dark)');
    consulta.addEventListener('change', aoMudar);
    return () => consulta.removeEventListener('change', aoMudar);
  } catch {
    return () => {};
  }
}

/**
 * Tema escolhido na TELA DE LOGIN (04/12/2026): ainda não se sabe quem é, então fica marcado nesta aba e,
 * depois do login, o menu do usuário grava como preferência dele.
 */
const CHAVE_LOGIN = 'minhacorretora:tema-do-login';

export function marcarTemaDoLogin(tema: TemaVisivel): void {
  try {
    sessionStorage.setItem(CHAVE_LOGIN, tema);
  } catch {
    /* sem sessionStorage: a escolha vale só neste computador */
  }
}

export function tirarTemaDoLogin(): TemaVisivel | null {
  try {
    const t = sessionStorage.getItem(CHAVE_LOGIN);
    sessionStorage.removeItem(CHAVE_LOGIN);
    return (TEMAS as readonly string[]).includes(t ?? '') ? (t as TemaVisivel) : null;
  } catch {
    return null;
  }
}

export const ehTemaVisivel = (t: unknown): t is TemaVisivel => (TEMAS as readonly unknown[]).includes(t);
