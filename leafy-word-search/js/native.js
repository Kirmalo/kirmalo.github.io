// Thin wrappers over Capacitor plugins, with browser fallbacks so the game also
// runs (and can be tested) as a plain web page.
(function (root) {
  'use strict';
  const Cap = root.Capacitor;
  const P = (Cap && Cap.Plugins) || {};
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());

  // ── Sound (synthesised; no audio files) ───────────────
  let ac = null;
  function ctx() {
    if (!ac) { const A = root.AudioContext || root.webkitAudioContext; if (!A) return null; ac = new A(); }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(freq, start, dur, { type = 'sine', vol = 0.12 } = {}) {
    const a = ctx(); if (!a) return;
    const t = a.currentTime + start;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const SOUNDS = {
    tap:   () => tone(880, 0, 0.06, { vol: 0.04 }),
    found: () => { tone(659, 0, 0.22); tone(988, 0.07, 0.3); },
    combo: () => { tone(784, 0, 0.18); tone(988, 0.06, 0.2); tone(1319, 0.12, 0.32); },
    miss:  () => tone(196, 0, 0.16, { type: 'triangle', vol: 0.06 }),
    hint:  () => { tone(523, 0, 0.2, { vol: 0.08 }); tone(784, 0.08, 0.25, { vol: 0.06 }); },
    win:   () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.09, 0.5, { vol: 0.1 })),
  };

  // ── Haptics ───────────────────────────────────────────
  function haptic(kind) {
    try {
      if (P.Haptics) {
        if (kind === 'win') return P.Haptics.notification({ type: 'SUCCESS' });
        if (kind === 'miss') return P.Haptics.notification({ type: 'WARNING' });
        return P.Haptics.impact({ style: kind === 'found' ? 'MEDIUM' : 'LIGHT' });
      }
      if (navigator.vibrate) navigator.vibrate(kind === 'win' ? [30, 40, 30] : kind === 'found' ? 20 : 8);
    } catch (e) { /* ignore */ }
  }

  // ── Share ─────────────────────────────────────────────
  async function share(text) {
    try {
      if (P.Share) { await P.Share.share({ text, dialogTitle: 'Share your result' }); return 'shared'; }
      if (navigator.share) { await navigator.share({ text }); return 'shared'; }
    } catch (e) { if (e && (e.name === 'AbortError' || /cancel/i.test(e.message || ''))) return 'cancelled'; }
    try { await navigator.clipboard.writeText(text); return 'copied'; } catch (e) { return 'failed'; }
  }

  // ── Daily reminder (local notification, no server) ────
  const REMINDER_ID = 1001;
  const canRemind = !!(isNative && P.LocalNotifications);
  async function setReminder(on, hhmm) {
    if (!canRemind) return false;
    const LN = P.LocalNotifications;
    try {
      await LN.cancel({ notifications: [{ id: REMINDER_ID }] });
      if (!on) return true;
      let perm = await LN.checkPermissions();
      if (perm.display !== 'granted') perm = await LN.requestPermissions();
      if (perm.display !== 'granted') return false;
      const [hour, minute] = hhmm.split(':').map(Number);
      await LN.schedule({ notifications: [{
        id: REMINDER_ID, title: 'Leafy Word Search', body: "Today's daily puzzle is ready 🌿",
        schedule: { on: { hour, minute }, allowWhileIdle: true },
        isExactNotification: false, // inexact is fine for a daily nudge; avoids the exact-alarm settings screen
      }] });
      return true;
    } catch (e) { return false; }
  }

  // ── System bars and app lifecycle ─────────────────────
  function setBarsDark(dark) {
    try { if (P.SystemBars) P.SystemBars.setStyle({ style: dark ? 'DARK' : 'LIGHT' }); } catch (e) { /* ignore */ }
  }
  function onBack(fn) { if (P.App) P.App.addListener('backButton', fn); }
  function onPause(fn) { if (P.App) P.App.addListener('pause', fn); }
  function exit() { if (P.App) P.App.exitApp(); }

  root.LeafyNative = {
    isNative, canRemind,
    sound: name => { try { SOUNDS[name] && SOUNDS[name](); } catch (e) { /* ignore */ } },
    haptic, share, setReminder, setBarsDark, onBack, onPause, exit,
  };
})(window);
