import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { app, session } from "electron";

/*
 * DIAGNOSTIC BUILD ONLY. Not for merging.
 *
 * Writes the EWS push log: `~/Library/Logs/Parula/ews-push.log` on macOS.
 * The backend (`B`) and the window (`W`) both write to it, with one clock.
 * One line per event: local time, source, event name, JSON data.
 */

const kMaxBytes = 50 * 1024 * 1024;
let logFile: string | null = null;
let linesWritten = 0;

function getLogFile(): string {
  if (!logFile) {
    let dir: string;
    try {
      dir = app.getPath("logs");
    } catch (ex) {
      dir = path.join(app.getPath("userData"), "logs");
    }
    fs.mkdirSync(dir, { recursive: true });
    logFile = path.join(dir, "ews-push.log");
  }
  return logFile;
}

export function diagLog(event: string, data: Record<string, any> = {}, time = Date.now(), source = "B"): void {
  try {
    let file = getLogFile();
    fs.appendFileSync(file, `${localTime(time)} ${source} ${event} ${JSON.stringify(data)}\n`);
    if (++linesWritten % 1000 == 0 && fs.statSync(file).size > kMaxBytes) {
      fs.renameSync(file, file.replace(/\.log$/, ".1.log"));
    }
  } catch (ex) {
    console.error(ex);
  }
}

/** Called by the window, with the time when the event happened there */
export function diagLogFromWindow(time: number, event: string, data: Record<string, any>): void {
  diagLog(event, data, time, "W");
}

function localTime(time: number): string {
  let d = new Date(time);
  let pad = (n: number, length = 2) => String(n).padStart(length, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** The network interfaces with their external addresses, e.g. `utun4` for a VPN tunnel */
export function networkInterfaces(): Record<string, string[]> {
  let result: Record<string, string[]> = {};
  for (let [name, addresses] of Object.entries(os.networkInterfaces())) {
    let external = (addresses ?? [])
      .filter(a => !a.internal && !a.address.startsWith("fe80:"))
      .map(a => a.address);
    if (external.length) {
      result[name] = external;
    }
  }
  return result;
}

/** Logs the network interfaces at the start and whenever they change,
 * e.g. when the VPN tunnel comes up or goes away */
export function watchNetworkInterfaces(): void {
  let last = "";
  let check = () => {
    let interfaces = networkInterfaces();
    let json = JSON.stringify(interfaces);
    if (json != last) {
      last = json;
      diagLog("net.interfaces", interfaces);
    }
  };
  check();
  setInterval(check, 10 * 1000);
}

/** Which proxy Chromium would use for this URL, following the macOS settings.
 * `HTTPConnection` connects directly and ignores them. */
export function logProxy(url: string, conn: number): void {
  session.defaultSession.resolveProxy(url).then(
    proxy => diagLog("http.proxy", { conn, proxy }),
    ex => diagLog("http.proxy", { conn, error: String(ex) }));
}

/** Which network interface and gateway the OS uses for this IP address. macOS only. */
export function logRoute(ip: string, conn: number): void {
  if (process.platform != "darwin" || !ip) {
    return;
  }
  execFile("/sbin/route", ["-n", "get", ip], { timeout: 3000 }, (ex, stdout) => {
    let route = String(stdout ?? "").split("\n").map(line => line.trim())
      .filter(line => /^(route to|destination|gateway|interface|flags):/.test(line));
    diagLog("net.route", { conn, ip, route, error: ex ? String(ex) : undefined });
  });
}
