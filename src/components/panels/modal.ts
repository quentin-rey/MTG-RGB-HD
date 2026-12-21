import { useEffect } from 'react';
import type * as React from 'react';

export type UiTheme = 'dark' | 'light';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What makes a window modal (A11Y-04 in the audit), for a panel marked `role="dialog"` and
 * `aria-modal`: while it is open the rest of the page is `inert`, so neither Tab nor a screen
 * reader nor a click reaches it; focus moves into the panel, Tab cycles inside it, and on close
 * focus goes back to where it was, the button that opened it most often.
 *
 * Not a native `<dialog>` with `showModal()`: that puts the window in the top layer and makes
 * everything else inert, the error banner included, which an export that fails shows while its
 * window stays open. Here the page is made inert sibling by sibling, from the panel up to <body>,
 * and an element marked `data-modal-exempt` (the error banner, the share toast) is left alone.
 */
export function useModalDialog(panelRef: React.RefObject<HTMLDivElement | null>, isOpen: boolean) {
  useEffect(() => {
    if (!isOpen) return;
    const panel = panelRef.current;
    if (!panel) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const madeInert: Element[] = [];
    for (let node: Element = panel; node.parentElement && node !== document.body; node = node.parentElement) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (sibling === node || sibling.hasAttribute('inert') || sibling.hasAttribute('data-modal-exempt')) continue;
        sibling.setAttribute('inert', '');
        madeInert.push(sibling);
      }
    }
    // A button inside may already hold the focus (`autoFocus`); otherwise the panel itself takes
    // it, so a screen reader starts from the window's title.
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    // Tab moves through the panel's controls here, wrapping around. `inert` alone would let it leave
    // for the browser's own controls after the last one, and Safari's Tab skips buttons unless a
    // system setting says otherwise, which left a window made of buttons with nothing to tab to.
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.getClientRects().length > 0);
      if (items.length === 0) return;
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next = index === -1
        ? (event.shiftKey ? items.length - 1 : 0)
        : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next].focus();
    };
    panel.addEventListener('keydown', handleTab);

    return () => {
      panel.removeEventListener('keydown', handleTab);
      madeInert.forEach((element) => element.removeAttribute('inert'));
      if (previous && previous !== document.body && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [isOpen, panelRef]);
}
