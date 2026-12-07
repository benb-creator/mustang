import { appGlobal } from "../app";

/*
 * DIAGNOSTIC BUILD ONLY. Not for merging.
 *
 * Writes a line to the EWS push log file. The backend writes the file,
 * see `desktop/backend/diagLog.ts`. Never throws.
 */

const kMaxPending = 1000;
let pending: [number, string, Record<string, any>][] = [];

export function diag(event: string, data: Record<string, any> = {}): void {
  try {
    if (pending.length < kMaxPending) {
      pending.push([Date.now(), event, data]);
    }
    let remoteApp = appGlobal.remoteApp;
    if (!remoteApp?.diagLogFromWindow) {
      return; // The backend is not connected yet. Sent with the next line.
    }
    for (let [time, logEvent, logData] of pending.splice(0)) {
      remoteApp.diagLogFromWindow(time, logEvent, logData)
        .catch(console.error);
    }
  } catch (ex) {
    console.error(ex);
  }
}

/** A short stand-in for an ID or name, so that the log holds no
 * folder IDs, subscription IDs or account names. FNV-1a. */
export function diagHash(value: any): string {
  if (value == null) {
    return String(value);
  }
  let hash = 0x811c9dc5;
  for (let char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** What the log needs to know about an exception */
export function diagError(ex: any): Record<string, any> {
  return {
    error: String(ex?.message ?? ex).slice(0, 300),
    errorName: ex?.name,
    code: ex?.code,
    type: ex?.type,
    reusedSocket: ex?.reusedSocket,
    responseStarted: ex?.responseStarted,
    connectionID: ex?.connectionID,
  };
}

/** The first property name of an EWS request, e.g. `m$SyncFolderItems` */
export function diagRequestName(request: any): string {
  return Object.keys(request ?? {})[0] ?? request?.constructor?.name;
}
