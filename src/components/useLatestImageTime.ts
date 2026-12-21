import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type * as L from 'leaflet';

import {
  fetchVerifiedFogLatestAvailableTime,
  fetchVerifiedLatestAvailableTime,
  getDrawnBaseProduct,
  getLatestAvailableTime,
  getSolarElevation,
  LAYER_FOG,
  LAYER_GEOCOLOUR,
  readStoredJson,
  safeSetLocalStorage,
  STORAGE_KEYS,
  type BaseProduct,
} from './dualMapViewerShared';

/**
 * The newest image that exists, and what follows it: the freshness probes, auto-update, "Dernier"
 * and the first load. `currentTime` stays in the viewer, since the map needs it before this can run.
 */
export function useLatestImageTime(options: {
  baseProduct: BaseProduct;
  currentTime: string;
  /** The first time shown came from a link or from storage, not from the heuristic. */
  hadRestoredCurrentTimeRef: RefObject<boolean>;
  isMapLoading: boolean;
  map2Instance: RefObject<L.Map | null>;
  /** The WMS layers on screen, stand-ins included (`getRenderedWmsLayers`). */
  renderedWmsLayers: string[];
  setCurrentTime: Dispatch<SetStateAction<string>>;
  /** The time of the share link, null without one. */
  sharedCurrentTime: string | null;
}) {
  const {
    baseProduct,
    currentTime,
    hadRestoredCurrentTimeRef,
    isMapLoading,
    map2Instance,
    renderedWmsLayers,
    setCurrentTime,
    sharedCurrentTime,
  } = options;

  // The single source of truth for "what is the newest image that actually exists". Everything
  // that needs to reason about freshness reads this: the "past image" badge (#52), auto-update
  // (#50), the date-input max, the animation range clamps and handleTimeChange's own clamp.
  //
  // It has to be *state*, not a bare `getLatestAvailableTime()` call per render, for the reason
  // both issues exist: that helper is a synchronous heuristic (now − 20min floored to 10min) that
  // nothing re-evaluates, so no render ever happens just because a new image was published — the
  // UI could not have told you a newer image existed even if it wanted to. Seeded from the
  // heuristic (instant, no network) and then kept honest by `fetchVerifiedLatestAvailableTime`,
  // which verifies against each *rendered* layer's own published time rather than assuming a
  // shared publishing lag. Only verified probe results are ever stored here — see the refresh
  // effect below for why that distinction is load-bearing (issue #55).
  const [latestAvailableTime, setLatestAvailableTime] = useState(() => getLatestAvailableTime());
  const latestAvailableDatePart = latestAvailableTime.split('T')[0];

  // Single place where a verified probe result is committed, shared by the refresh poll,
  // "Dernier" and the mount-time sync — they each applied their own copy of this comparison and
  // could drift apart.
  //
  // The seeded value above is the *unverified* heuristic, and that heuristic regularly overshoots
  // reality: its fixed 20-minute buffer is shorter than real publishing lag (RGB was measured at
  // ~28min while VIS/IR sat at ~18min). So the first verified probe is usually *older* than the
  // seed. Refusing to move backwards from it — which is what the plain monotonic guard did —
  // kept an invented timestamp until real publishing caught up ten-odd minutes later, showing a
  // "past image" badge while the view was on the newest image that exists, and stalling
  // auto-update for that whole window (issue #66). Monotonicity only makes sense between two
  // verified values, where a regression could only be noise; it must never protect a guess.
  const latestIsVerifiedRef = useRef(false);
  const commitVerifiedLatest = (verifiedTime: string, options?: { mayGoBackwards?: boolean }) => {
    // Read (and set) the flag before queueing the update: the updater below runs later, by which
    // point the ref would already say "verified" and the first probe would lose its exemption.
    const hadVerifiedValue = latestIsVerifiedRef.current;
    latestIsVerifiedRef.current = true;
    setLatestAvailableTime((previous) => {
      if (!hadVerifiedValue || options?.mayGoBackwards) return verifiedTime;
      return verifiedTime > previous ? verifiedTime : previous;
    });
  };

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState<boolean>(
    () => readStoredJson<boolean>(STORAGE_KEYS.autoUpdate, false),
  );
  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.autoUpdate, JSON.stringify(autoUpdateEnabled));
  }, [autoUpdateEnabled]);

  // The one predicate both issues are built on. #52 renders a cue when this is false; #50 only
  // advances while it is true. Deriving both from the same comparison is the point of doing them
  // together — two independent staleness checks would drift apart, the same way the live and
  // export renderers did before their blending math was centralised into
  // `computeLayerBlendState` (dualMapViewerShared.ts).
  const isAtLatest = currentTime >= latestAvailableTime;

  // What the freshness probe checks. With fog, GeoColour and fog both, whichever is drawn now:
  // see `pickFogLatestTime`. The key then stays put when fog and GeoColour take turns.
  const probeLayers = baseProduct === 'fog'
    ? [...new Set([...renderedWmsLayers, LAYER_FOG, LAYER_GEOCOLOUR])]
    : renderedWmsLayers;
  const probeLayersKey = [...probeLayers].sort().join(',');
  const isFogDrawnAt = (time: string) => {
    const center = map2Instance.current?.getCenter();
    // Without a map yet, assume fog is drawn: its own latest time then caps the result.
    if (!center) return true;
    return getDrawnBaseProduct('fog', time, getSolarElevation(new Date(time + 'Z'), center.lat, center.lng)) === 'fog';
  };
  const probeLatest = (layers: string[]) => (baseProduct === 'fog'
    ? fetchVerifiedFogLatestAvailableTime(layers, isFogDrawnAt)
    : fetchVerifiedLatestAvailableTime(layers));

  // Keeps `latestAvailableTime` current. Deliberately NOT a plain setInterval on its own:
  // browsers throttle timers hard in a backgrounded tab, and "came back to the app after two
  // hours" is precisely the situation issue #52 is about — so a visibilitychange re-probe is the
  // part that actually matters, with the interval covering a tab left open in the foreground.
  // MTG publishes every 10 minutes; probing every 5 keeps the badge honest without being chatty
  // (one small scoped GetCapabilities per rendered layer, no GetMap traffic).
  const previousRenderedLayersKeyRef = useRef(probeLayersKey);
  useEffect(() => {
    // Bringing a laggier layer into view (enabling IR, or dusk switching the base to it) can
    // legitimately move the verified latest *backwards*; that first probe after a layer-set
    // change is therefore allowed to lower the value. Within a stable layer set it is not, since
    // a regression there could only be noise.
    const layerSetChanged = previousRenderedLayersKeyRef.current !== probeLayersKey;
    previousRenderedLayersKeyRef.current = probeLayersKey;

    let cancelled = false;
    const layers = probeLayersKey ? probeLayersKey.split(',') : [];

    const refreshLatest = async (mayGoBackwards: boolean) => {
      const probe = await probeLatest(layers);
      if (cancelled) return;
      // Unverified results are dropped outright rather than stored (issue #55). An unverified
      // result is the plain now−20min heuristic, whose fixed buffer is regularly shorter than
      // RGB's real publishing lag — storing it would move the view onto a slot RGB does not have,
      // and GeoServer serves that as a neighbouring frame instead of an error, which is the
      // desync itself. Keeping the last known-good value and waiting for the next probe is always
      // the safer failure mode: at worst the badge is a few minutes conservative.
      if (!probe.verified) return;
      commitVerifiedLatest(probe.time, { mayGoBackwards });
    };

    void refreshLatest(layerSetChanged);
    const intervalId = window.setInterval(() => { void refreshLatest(false); }, 5 * 60 * 1000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshLatest(false);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
    // `probeLatest` only changes with the product, which changes the key; it reads the map centre
    // from a ref when it runs.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [probeLayersKey]);

  // True while an auto-update refresh is loading tiles nobody asked for. Used only to keep the
  // blocking "Chargement des tuiles" modal from popping up unattended every 10 minutes, which is
  // exactly the passive/kiosk use case auto-update exists for. Any user-initiated time change
  // clears it, so a real interaction always gets the real indicator back.
  const [isBackgroundRefresh, setIsBackgroundRefresh] = useState(false);
  const wasMapLoadingRef = useRef(false);
  useEffect(() => {
    // Only clear on a true→false transition: clearing whenever `isMapLoading` is false would
    // cancel the flag in the gap between setting it and the tile cycle actually starting.
    if (wasMapLoadingRef.current && !isMapLoading) setIsBackgroundRefresh(false);
    wasMapLoadingRef.current = isMapLoading;
  }, [isMapLoading]);

  // Auto-update (#50). Advances only when a genuinely newer slot appears AND the user was already
  // on the previous latest — comparing against the *previous* `latestAvailableTime` is what
  // distinguishes "a new image was published" from "the user deliberately scrubbed back", which
  // `isAtLatest` alone cannot tell apart once a new slot exists. So scrubbing into the past pauses
  // auto-update implicitly, and "Dernier" resumes it; without that, this would drag the user
  // forward against their will and re-break the persistence fix of #21.
  const previousLatestAvailableTimeRef = useRef(latestAvailableTime);
  useEffect(() => {
    const previousLatest = previousLatestAvailableTimeRef.current;
    previousLatestAvailableTimeRef.current = latestAvailableTime;

    if (!autoUpdateEnabled) return;
    if (latestAvailableTime <= previousLatest) return;
    if (currentTime < previousLatest) return;

    setIsBackgroundRefresh(true);
    setCurrentTime(latestAvailableTime);
  }, [latestAvailableTime, autoUpdateEnabled, currentTime, setCurrentTime]);

  const [isJumpingToLatest, setIsJumpingToLatest] = useState(false);

  // The plain `getLatestAvailableTime()` heuristic (now minus a fixed buffer) assumes every WMS
  // layer publishes within that same margin, but RGB/VIS/IR can each lag independently — see
  // `fetchVerifiedLatestAvailableTime`'s comment for why that silently desyncs RGB and VIS at the
  // exact instant this button is meant to guarantee freshness. Probes each *rendered* layer's real
  // latest-published time first (briefly, with its own fallback/timeout) so "jump to latest"
  // actually lands on a timestamp every layer on screen genuinely has data for.
  const jumpToLatest = async () => {
    if (isJumpingToLatest) return;
    setIsJumpingToLatest(true);
    try {
      const probe = await probeLatest(probeLayers);
      // An unverified probe is the bare heuristic, which can name a slot some rendered layer does
      // not have — jumping there is precisely the desync of issue #55. Fall back to the last
      // verified value we already hold instead; it is guaranteed good, only possibly a little old.
      const target = probe.verified ? probe.time : latestAvailableTime;
      // Fold the result into the shared latest-available state before moving: otherwise a
      // verified time newer than what polling has seen would be clamped straight back down by
      // handleTimeChange, and "Dernier" would refuse to reach the actual latest image.
      if (probe.verified) {
        commitVerifiedLatest(probe.time);
      }
      setIsBackgroundRefresh(false);
      setCurrentTime(target);
    } finally {
      setIsJumpingToLatest(false);
    }
  };

  useEffect(() => {
    const requested = new Date(currentTime + 'Z');
    const latest = new Date(latestAvailableTime + 'Z');
    if (requested.getTime() > latest.getTime()) {
      // Deliberate: clamps a time that the verified latest has moved behind.
      // oxlint-disable-next-line react/set-state-in-effect
      setCurrentTime(latestAvailableTime);
    }
  }, [currentTime, latestAvailableTime, setCurrentTime]);

  // `currentTime`'s initial state (in the viewer) is seeded with the same synchronous
  // `getLatestAvailableTime()` heuristic that `fetchVerifiedLatestAvailableTime` exists to correct
  // for "jump to latest" (see that function's comment) — RGB/VIS/IR can each lag independently,
  // so the naive guess can silently land on a timestamp only some rendered layers actually have
  // data for. That's the intermittent RGB/VIS desync users still see on a fresh page load (no
  // share link, no persisted time either): the "jump to latest" fix only covered the L
  // shortcut/"Dernier" button, not this initial mount. Re-probes once on mount and snaps to the
  // genuinely-synced timestamp — but only if the user hasn't already navigated away from the
  // initial guess while the probe (up to 4s) was in flight, so this can't clobber an intentional
  // time change. Also skipped entirely whenever the initial time came from a share link or from
  // localStorage (`hadRestoredCurrentTimeRef`, set by the viewer) — otherwise this would silently snap a
  // deliberately-restored past time back to "latest" a few seconds after every reload.
  //
  // Auto-update (#50) is the one deliberate exception to that skip: having it on means "I want
  // live imagery", so it outranks the remembered timestamp and we do snap forward on load. A
  // share link still wins over both — a shared link is a snapshot of a specific moment, and
  // yanking the recipient to "now" would destroy the thing that was shared.
  const initialCurrentTimeRef = useRef(currentTime);
  const autoUpdateEnabledOnMountRef = useRef(autoUpdateEnabled);
  useEffect(() => {
    const shouldFollowLatestOnMount = autoUpdateEnabledOnMountRef.current && !sharedCurrentTime;
    if (hadRestoredCurrentTimeRef.current && !shouldFollowLatestOnMount) return;
    let cancelled = false;
    setIsJumpingToLatest(true);
    probeLatest(probeLayers)
      .then((probe) => {
        if (cancelled) return;
        // Same rule as everywhere else (#55): only a verified time is safe to render. If the
        // probe failed, leave the heuristic seed alone rather than committing to another guess —
        // the polling effect will correct it as soon as one probe succeeds.
        if (!probe.verified) return;
        commitVerifiedLatest(probe.time);
        setCurrentTime((prev) => (prev === initialCurrentTimeRef.current ? probe.time : prev));
      })
      .finally(() => {
        if (!cancelled) setIsJumpingToLatest(false);
      });
    return () => {
      cancelled = true;
    };
    // Intentionally mount-only: this re-probes the initial guess exactly once, not on every
    // activeLayers/sharedSnapshot change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    autoUpdateEnabled,
    isAtLatest,
    isBackgroundRefresh,
    isJumpingToLatest,
    jumpToLatest,
    latestAvailableDatePart,
    latestAvailableTime,
    setAutoUpdateEnabled,
    setIsBackgroundRefresh,
  };
}
