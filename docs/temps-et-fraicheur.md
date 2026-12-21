# Time, freshness and share links

## Image freshness

`latestAvailableTime` (state in `useLatestImageTime.ts`) is the single source of
truth for "what is the newest image that actually exists", and `isAtLatest`
is the single predicate derived from it. Everything freshness-related reads
those two: the amber "Image passée" badge (issue #52), auto-update (issue
#50), the date input's `max`, the animation range clamps, and
`handleTimeChange`'s clamp. Don't reintroduce ad-hoc `getLatestAvailableTime()`
calls for these — that helper is a *synchronous heuristic* (now − 20min,
floored to 10min) that nothing re-evaluates, so a component calling it
directly can never re-render just because a new image was published, which is
the gap that made both issues possible. It's fine as the instant seed value
and as the network fallback; `fetchVerifiedLatestAvailableTime` is what keeps
it honest, on a 5-minute interval **plus** a `visibilitychange` re-probe — the
latter is the one that matters, since timers are throttled in a background tab
and "came back after two hours" is exactly issue #52's scenario.

Two properties of that probe are load-bearing, both learned from issue #55:
- **It verifies the layers actually *rendered*, not `activeLayers`.** At dusk
  `isNightFallbackActive` draws a stand-in as the base (GeoColour in RGB+VIS
  mode, raw IR in VIS+IR mode) that `activeLayers` does not name, so probing the flagged-active set checked the
  freshness of layers that weren't on screen while ignoring one that was. The
  set comes from `getRenderedWmsLayers`, derived from `computeLayerBlendState`
  so it cannot drift from what the renderers draw.
- **Only `verified: true` results are ever stored.** The probe returns
  `{ time, verified }`; an unverified result is the bare heuristic, whose fixed
  buffer is regularly *shorter* than a layer's real publishing lag (measured:
  RGB ~28min while VIS/IR sat at ~18min). Storing one puts the view on a slot
  some layer lacks, and GeoServer answers that by silently serving a
  neighbouring frame instead of erroring — that silent substitution *is* the
  RGB/VIS desync. Keep the last known-good value and wait for the next probe.

The verified time is floored to the 10-minute grid (`floorToTenMinutes`):
lightning is published every 5 minutes, and on a day it lags the other layers
its latest time could fall between two slider steps. One 5-minute lightning
slot is shown per 10-minute step, the one at the step's own time.

Overlays are probed like the base, so switching one on can hold "Dernier"
back. Rain (`h40b`) comes out about 28 to 31 minutes after its slot, against
18 to 21 for VIS and IR: with rain on in a VIS or IR view, the latest time is
usually one 10-minute step earlier than without it. If `h40b` stops being
published, the latest time stops with it while rain is on; switching rain off
lets it move again.

With fog selected, the probe checks GeoColour and fog together
(`fetchVerifiedFogLatestAvailableTime`). The latest time of the other layers,
GeoColour among them, stands where fog has no image at that time (day at the
map centre, or 10:00 to 13:50 UTC), since GeoColour is what shows there;
otherwise fog's own latest time caps it (`pickFogLatestTime`). Probing fog
alone held "Dernier" on 09:50 until the 14:00 image came out, about 14:30,
wherever the map centre was still dark at 09:50 (Iceland or northern
Scandinavia in winter, the western edge of the disk in the early morning).
The probe key lists both layers, so fog and GeoColour taking turns is not a
layer-set change.

Monotonicity is scoped to a stable layer set: bringing a laggier layer into
view may legitimately move the verified latest backwards, so the first probe
after a layer-set change may lower it, while noise within one set may not.

Three behaviors here are deliberate and easy to "fix" into bugs:
- **Auto-update advances only when a newer slot appears *and* the user was on
  the previous latest.** It compares against the *previous* `latestAvailableTime`
  (`previousLatestAvailableTimeRef`), because `isAtLatest` alone cannot tell
  "a new image was published" apart from "the user scrubbed back" once a new
  slot exists. Scrubbing into the past therefore pauses auto-update
  implicitly (the button turns amber) and "Dernier" resumes it. Advancing on
  `!isAtLatest` instead would drag the user forward mid-analysis and re-break
  the persistence fix of #21.
- **Auto-update outranks the remembered timestamp on load, but a share link
  outranks both.** Having auto-update on means "I want live imagery"; a share
  link is a snapshot of a specific moment and yanking the recipient to "now"
  would destroy what was shared.
- **An auto-update refresh must not raise the blocking loading modal**
  (`isBackgroundRefresh` gates it). A modal appearing unattended every 10
  minutes defeats the passive/kiosk use case auto-update exists for. Any
  user-initiated time change clears the flag, so real interactions still get
  the real indicator.

Auto-update is intentionally **not** part of `ShareSnapshot`.

## Share links and persistence

Current view state (time, map center/zoom, active layers, all adjustment
values, the animation panel's range/speed/size/boomerang, the GIF and WebM
file settings, theme, language) can be serialized into a URL query param
(`encodeShareSnapshot`/`decodeShareSnapshot` in `shareSnapshot.ts`) so a
shared link reproduces the exact same view. Independently, most settings
auto-persist to `localStorage` (see `STORAGE_KEYS` in
`dualMapViewerShared.ts`) so a revisit without a share link restores the last
session. Language and theme are the reader's, not the sender's: a link's
language and theme only apply to a visitor who never picked one, and are not
saved. Both are saved when the visitor picks them (`chooseLanguage`,
`chooseThemeMode`) and on every visit without a link, so a visitor who kept
the defaults still has them stored when a link in another language comes.
A visit opened from a link never writes them. The header's share button shows a transient green checkmark
(`justCopiedShareLink` state in `DualMapViewer.tsx`, ~1.6s) after a
successful copy — that's separate from the toast (`shareToastMessage` from
`useShareLink.ts`, ~2.2s), which also fires on the `Shift+S` keyboard
shortcut where there's no button to put a checkmark on.
