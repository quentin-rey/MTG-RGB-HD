/**
 * The export's error messages the interface tells apart. Out of the export itself, which is loaded
 * on demand: the interface must be able to name an error without loading it.
 */

/** The server dropped its CORS header: the images display, but their pixels cannot be read. */
export const WMS_CORS_BLOCKED = 'wms-cors-blocked';
/** The slot exists in the request but not in the archive. */
export const WMS_TIME_UNAVAILABLE = 'wms-time-unavailable';
/** The user stopped the sequence being prepared. */
export const RENDER_CANCELLED = 'render-cancelled';

/** The imagery is reachable but the browser refuses to let the page read its pixels, because the
 *  WMS server stopped sending its CORS header. Nothing the user can act on — so say that, rather
 *  than sending them to check a connection that is working fine. */
export const isWmsCorsBlocked = (error: unknown) => error instanceof Error && error.message === WMS_CORS_BLOCKED;
