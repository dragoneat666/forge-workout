// components/AppShell.js — Pieces only the Android app needs
//
//   ServerSetup     first launch: which server to talk to (the NetBird address).
//                   Typed in on the phone and kept there, never in the code.
//   UpdateBanner    "a new version is ready" when the server has a newer build
//                   than the installed app; tapping it opens the download in
//                   the phone's browser.
//   useAndroidBack  the phone's Back gesture: closes a dialog or the menu, then
//                   steps back a screen, then goes Home, then leaves the app.
//
// In a browser none of them do anything: the pages come from the server itself.

import React, { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { apiFetch, isNative, serverUrl, setServerUrl, serverPath } from '../server';

export function needsServer() {
  return isNative && !serverUrl();
}

export function ServerSetup({ onDone }) {
  const [address, setAddress] = useState(serverUrl() || 'http://');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function connect(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const before = serverUrl();
    let url = address.trim();
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    try {
      setServerUrl(url);
      // Gives up after 10 seconds: with NetBird off the phone can otherwise
      // wait minutes before admitting the server isn't there.
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      const res = await apiFetch('/api/health', { signal: ctrl.signal }).finally(() => clearTimeout(timer));
      const data = await res.json().catch(() => ({}));
      if (data.app !== 'forge') throw new Error('That address answered, but not like Forge');
      onDone();
    } catch (err) {
      setServerUrl(before);
      setError(err.name === 'AbortError' || /reach the server/.test(err.message)
        ? "Can't reach that address. Is NetBird connected, and is the port right (3001)?"
        : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="server-setup">
      <form className="card" onSubmit={connect}>
        <div className="logo" style={{ fontSize: 28 }}>⚡ FORGE</div>
        <p style={{ color: 'var(--text2)', margin: '6px 0 18px' }}>Which server should this phone use?</p>
        <div className="form-group">
          <label className="form-label" htmlFor="server-address">Server address</label>
          <input id="server-address" className="form-input" value={address} onChange={e => setAddress(e.target.value)}
            inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            placeholder="http://<server address>:3001" />
          <div style={{ color: 'var(--text3)', fontSize: 12, marginTop: 6 }}>
            The server's NetBird address with Forge's port, 3001 — the same address as the website.
          </div>
        </div>
        <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || address.trim().length < 10}>
          {busy ? 'Checking…' : 'Connect'}
        </button>
        {error && <p style={{ color: 'var(--red)', marginTop: 12, fontSize: 13 }}>{error}</p>}
      </form>
    </div>
  );
}

export function UpdateBanner() {
  const [latest, setLatest] = useState(null);

  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    (async () => {
      try {
        const [info, server] = await Promise.all([
          CapApp.getInfo(),
          apiFetch('/api/app/latest').then(r => r.json()),
        ]);
        if (!cancelled && server.versionCode && server.versionCode > Number(info.build)) setLatest(server);
      } catch { /* offline or no app on the server: no banner */ }
    })();
    return () => { cancelled = true; };
  }, []);

  if (!latest) return null;
  return (
    // A plain link to another address: the app hands it to the phone's browser.
    <a className="update-banner" href={serverPath('/download/forge.apk')}>
      📲 A new version ({latest.versionName}) is ready. Tap to update.
    </a>
  );
}

// The last element matching `selector` that is on screen.
function lastVisible(selector) {
  const all = [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length > 0);
  return all[all.length - 1] || null;
}

export function useAndroidBack({ drawerOpen, closeDrawer, view, goHome }) {
  // The listener is added once; it reads the latest screen state from here.
  const state = useRef({});
  state.current = { drawerOpen, closeDrawer, view, goHome };

  useEffect(() => {
    if (!isNative) return undefined;
    const handle = CapApp.addListener('backButton', () => {
      const s = state.current;
      const backdrop = lastVisible('.modal-backdrop');
      if (backdrop) {
        // Dialogs close when their dark background is tapped; the few that
        // don't get their Cancel / ✕ button pressed instead.
        backdrop.click();
        if (document.body.contains(backdrop)) {
          const close = [...backdrop.querySelectorAll('button')]
            .find(b => /^(cancel|close|✕|×)$/i.test(b.textContent.trim()));
          if (close) close.click();
        }
        return;
      }
      if (s.drawerOpen) { s.closeDrawer(); return; }
      const back = lastVisible('[data-back]');
      if (back) { back.click(); return; }
      if (s.view !== 'home') { s.goHome(); return; }
      CapApp.minimizeApp();
    });
    return () => { handle.then(h => h.remove()); };
  }, []);
}
