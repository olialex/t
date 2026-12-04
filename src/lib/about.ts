import type { AboutConfig, Cta } from '../types.ts';
import { isExternalHref, type StoreUrls } from './urls.ts';

export interface ResolvedButton {
  visible: boolean;
  label: string;
  href: string;
  external: boolean;
}

function resolveButton(cta: Cta | undefined, urls: StoreUrls, whatsappUrl: string): ResolvedButton {
  const label = (cta?.label ?? '').trim();
  if (!label) return { visible: false, label: '', href: '#', external: false };
  const rawHref = (cta?.href ?? '').trim();
  if (!rawHref || rawHref === '#') {
    const ext = isExternalHref(whatsappUrl);
    return { visible: true, label, href: whatsappUrl || urls.home(), external: ext };
  }
  const href = urls.resolve(rawHref);
  return { visible: true, label, href, external: isExternalHref(href) };
}

/**
 * Resuelve los dos botones de «Sobre nosotros» para la portada, la página `/nosotros` y la vista previa.
 * - Si `secondaryCta` nunca se configuró (`undefined`), muestra el enlace clásico («Conócenos más» o «Explorar catálogo»).
 * - Si el comerciante borra el texto (`label: ''`), el botón se oculta por completo.
 */
export function resolveAboutButtons(
  about: Pick<AboutConfig, 'cta' | 'secondaryCta'>,
  urls: StoreUrls,
  whatsappUrl: string,
  options?: { onAboutPage?: boolean },
): { primary: ResolvedButton; secondary: ResolvedButton } {
  const primary = resolveButton(about.cta, urls, whatsappUrl);

  let sec: Cta | undefined = about.secondaryCta;
  if (sec === undefined) {
    sec = options?.onAboutPage
      ? { label: 'Explorar catálogo', href: '/catalogo' }
      : { label: 'Conócenos más', href: '/nosotros' };
  } else if (options?.onAboutPage && sec.label.trim() && sec.href.trim() === '/nosotros') {
    // En la propia página /nosotros, si sigue apuntando a /nosotros, redirige al catálogo.
    sec = { label: sec.label === 'Conócenos más' ? 'Explorar catálogo' : sec.label, href: '/catalogo' };
  }

  const secondary = resolveButton(sec, urls, whatsappUrl);
  return { primary, secondary };
}
