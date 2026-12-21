import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

type Toggle = Dispatch<SetStateAction<boolean>>;

export type ShortcutActions = {
  isMapLocked: boolean;
  jumpToLatest: () => Promise<void>;
  notifyMapLocked: () => void;
  openExportModal: () => void;
  requestPlaybackExit: (apply: () => void) => boolean;
  resetAdjustments: () => void;
  setFireHotspotEnabled: Toggle;
  setIsAdjustmentsOpen: Toggle;
  setIsAnimationPanelOpen: Toggle;
  setIsHelpOpen: Toggle;
  setIsInfoOpen: Toggle;
  shareCurrentViewWithFeedback: () => Promise<void>;
  shortcutsEnabled: boolean;
};

/**
 * The shortcut handlers, always current. A window listener rebuilt on every render is both waste
 * and a trap: the version that closed over stale state is exactly how the arrow keys came to
 * skip the animation's exit confirmation. Reading them from a ref at keypress time removes both
 * problems at once.
 */
export function useGlobalShortcuts(actions: ShortcutActions) {
  const shortcutActionsRef = useRef(actions);
  // Runs after every render deliberately — keeping the handlers current is the point.
  useEffect(() => {
    shortcutActionsRef.current = actions;
  });

  useEffect(() => {
    const handleGlobalShortcuts = (event: KeyboardEvent) => {
      const actions = shortcutActionsRef.current;
      // Every shortcut here is a character key, `?` and Shift+S included. The arrows, not
      // characters, stay with the time dock.
      if (!actions.shortcutsEnabled) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() ?? '';
      const isEditable = target?.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select';
      if (isEditable) return;
      // Cmd/Ctrl/Alt combinations belong to the browser: Cmd+R used to reset every adjustment
      // instead of reloading the page.
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key;
      const lowerKey = key.toLowerCase();

      // A modal window covers an inert page: nothing acts behind it, and no second window opens
      // over it, whose closing would hand the page back under the other one (A11Y-04). `I` and `?`
      // still close their own window.
      if (document.querySelector('[aria-modal="true"]')) {
        if (lowerKey === 'i') actions.setIsInfoOpen(false);
        if (key === '?') actions.setIsHelpOpen(false);
        return;
      }

      if (event.shiftKey && lowerKey === 's') {
        event.preventDefault();
        void actions.shareCurrentViewWithFeedback();
        return;
      }

      // Since issue #78 the export modal is image-only, so `A` opening it too made it a duplicate
      // of `D`. It now opens the animation panel, which is where GIF and WebM live.
      if (lowerKey === 'a') {
        event.preventDefault();
        actions.setIsAnimationPanelOpen((previous) => !previous);
        return;
      }

      if (lowerKey === 'd') {
        event.preventDefault();
        actions.openExportModal();
        return;
      }

      if ((lowerKey === 'f' || lowerKey === 'r' || lowerKey === 's') && actions.isMapLocked) {
        event.preventDefault();
        actions.notifyMapLocked();
        return;
      }

      if (lowerKey === 'f') {
        event.preventDefault();
        actions.setFireHotspotEnabled((prev) => !prev);
        return;
      }

      if (lowerKey === 'l') {
        event.preventDefault();
        // Same guard as the "Dernier" button: jumping to the latest image ends a running
        // animation, and a shortcut that skips the confirmation the button raises would make the
        // rule impossible to trust.
        if (actions.requestPlaybackExit(() => { void actions.jumpToLatest(); })) return;
        void actions.jumpToLatest();
        return;
      }

      if (lowerKey === 'r') {
        event.preventDefault();
        actions.resetAdjustments();
        return;
      }

      if (lowerKey === 's') {
        event.preventDefault();
        actions.setIsAdjustmentsOpen((prev) => !prev);
        return;
      }

      if (lowerKey === 'i') {
        event.preventDefault();
        actions.setIsInfoOpen((prev) => !prev);
        return;
      }

      if (key === '?') {
        event.preventDefault();
        actions.setIsHelpOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
    // Empty on purpose: every action the handler calls is read from `shortcutActionsRef` at the
    // moment the key is pressed, so the listener is attached once for the life of the component
    // instead of being torn down and rebuilt on every render — which is what listing the handlers
    // here amounted to, since each one is a new function on each pass.
  }, []);
}
