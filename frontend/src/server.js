// src/server.js — where the Forge server is.
//
// On the website the pages come from the server itself, so paths like
// /api/days and /uploads/x.jpg work as they are. In the Android app the pages
// come from inside the app, so every call and file needs the server's address
// in front: the address typed in the first time the app opens (kept on the
// phone, never in the code).

import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
const SERVER_KEY = 'forge.server';

export function serverUrl() {
  if (!isNative) return '';
  try { return localStorage.getItem(SERVER_KEY) || ''; } catch { return ''; }
}

export function setServerUrl(url) {
  try { localStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, '')); } catch { /* private mode */ }
}

// A path on the server (/api/..., /uploads/..., /animations/...) as an address
// this page can load. Full addresses, data: and blob: pictures pass through.
export function serverPath(path) {
  if (!path || typeof path !== 'string' || /^(https?:|data:|blob:)/i.test(path)) return path;
  return `${serverUrl()}${path}`;
}

// fetch() for a path on the server, with a plain message when the server
// can't be reached at all (from the phone that is nearly always NetBird off).
export async function apiFetch(path, options) {
  try {
    return await fetch(serverPath(path), options);
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new Error(isNative ? "Can't reach the server. Is NetBird connected?" : "Can't reach the server");
  }
}
