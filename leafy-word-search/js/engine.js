// Leafy Word Search: pure game logic (no DOM). Loaded by the app as a plain
// script (window.LeafyEngine) and by the unit tests through require().
(function (root) {
  'use strict';

  const DE = [[0, 1], [1, 0], [1, 1]];                                       // easy: forward only
  const DA = [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0], [-1, -1], [-1, 1]];
  const DIFFS = {
    easy:   { size: 10, count: 9,  dirs: DE },
    medium: { size: 13, count: 10, dirs: DA },
    hard:   { size: 16, count: 11, dirs: DA },
  };
  const DIFF_NAMES = ['easy', 'medium', 'hard'];
  const HINTS_PER_PUZZLE = 3;
  const GAME_VERSION = 2;

  // ── Dates (local time) ────────────────────────────────
  const pad = n => String(n).padStart(2, '0');
  function dateKey(d = new Date()) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
  function dateSeed(k) { return parseInt(k.replace(/-/g, ''), 10); }

  // ── Randomness ────────────────────────────────────────
  function seededRNG(seed) {
    let s = seed;
    return () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };
  }
  function shuffle(arr, rnd = Math.random) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const fitting = (words, size) => words.filter(w => w.length <= size);

  // ── Puzzle choice ─────────────────────────────────────
  // Sat/Sun hard, Wed/Thu medium, Mon/Tue/Fri easy.
  function weekdayDifficulty(key) { return DIFF_NAMES[[2, 0, 0, 1, 1, 0, 2][parseKey(key).getDay()]]; }

  function dailyCategoryIndex(key, pools) {
    const diff = weekdayDifficulty(key);
    return Math.floor(seededRNG(dateSeed(key))() * pools[diff].length);
  }

  // Same date → same puzzle on every device. Avoids repeating yesterday's category
  // when both days share a difficulty.
  function getDailyPuzzle(key, pools) {
    const rng = seededRNG(dateSeed(key));
    const difficulty = weekdayDifficulty(key);
    const list = pools[difficulty];
    let idx = Math.floor(rng() * list.length);
    const y = addDays(key, -1);
    if (list.length > 1 && weekdayDifficulty(y) === difficulty && dailyCategoryIndex(y, pools) === idx) idx = (idx + 1) % list.length;
    const cat = list[idx];
    const { size, count, dirs } = DIFFS[difficulty];
    const words = shuffle(fitting(cat.words, size), rng).slice(0, count);
    const { grid, placed } = makeGrid(words, size, dirs, rng);
    return { key, difficulty, cat: cat.cat, grid, placed };
  }

  function getFreePuzzle(difficulty, pools, rnd = Math.random, avoidCat) {
    const list = pools[difficulty];
    let choices = list.filter(c => c.cat !== avoidCat);
    if (!choices.length) choices = list;
    const cat = choices[Math.floor(rnd() * choices.length)];
    const { size, count, dirs } = DIFFS[difficulty];
    const words = shuffle(fitting(cat.words, size), rnd).slice(0, count);
    const { grid, placed } = makeGrid(words, size, dirs, rnd);
    return { difficulty, cat: cat.cat, grid, placed };
  }

  // ── Grid generation ───────────────────────────────────
  function tryGrid(words, size, dirs, rnd) {
    const grid = Array.from({ length: size }, () => Array(size).fill(''));
    const placed = [];
    for (const word of shuffle(words, rnd)) {
      for (let a = 0; a < 300; a++) {
        const [dr, dc] = dirs[Math.floor(rnd() * dirs.length)];
        const span = word.length - 1;
        const rMin = dr < 0 ? span : 0, rMax = size - (dr > 0 ? span : 0);
        const cMin = dc < 0 ? span : 0, cMax = size - (dc > 0 ? span : 0);
        if (rMax <= rMin || cMax <= cMin) continue;
        const r0 = rMin + Math.floor(rnd() * (rMax - rMin));
        const c0 = cMin + Math.floor(rnd() * (cMax - cMin));
        const cells = [];
        let fits = true;
        for (let i = 0; i < word.length; i++) {
          const r = r0 + i * dr, c = c0 + i * dc;
          if (grid[r][c] && grid[r][c] !== word[i]) { fits = false; break; }
          cells.push({ r, c });
        }
        if (fits) { cells.forEach(({ r, c }, i) => { grid[r][c] = word[i]; }); placed.push({ word, cells }); break; }
      }
    }
    const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!grid[r][c]) grid[r][c] = alpha[Math.floor(rnd() * 26)];
    return { grid, placed };
  }

  // Retries whole layouts so no word is silently dropped; keeps the best attempt.
  function makeGrid(words, size, dirs, rnd = Math.random) {
    let best = null;
    for (let t = 0; t < 50; t++) {
      const g = tryGrid(words, size, dirs, rnd);
      if (!best || g.placed.length > best.placed.length) best = g;
      if (g.placed.length === words.length) break;
    }
    return best;
  }

  // ── Selection ─────────────────────────────────────────
  // Cells from a to b, snapped to the nearest straight or 45° line.
  function lineBetween(a, b) {
    if (!a) return [];
    if (!b) return [a];
    let dr = b.r - a.r, dc = b.c - a.c;
    const ar = Math.abs(dr), ac = Math.abs(dc);
    if (dr && dc && ar !== ac) {
      // snap: whichever of straight or diagonal is closer
      if (Math.min(ar, ac) * 2 < Math.max(ar, ac)) { if (ar > ac) dc = 0; else dr = 0; }
      else { const m = Math.max(ar, ac); dr = Math.sign(dr) * m; dc = Math.sign(dc) * m; }
    }
    const steps = Math.max(Math.abs(dr), Math.abs(dc));
    const ur = Math.sign(dr), uc = Math.sign(dc);
    return Array.from({ length: steps + 1 }, (_, i) => ({ r: a.r + i * ur, c: a.c + i * uc }));
  }
  const inGrid = (cells, n) => cells.every(({ r, c }) => r >= 0 && c >= 0 && r < n && c < n);

  // Returns the placed word matched by the selection (either direction), or null.
  function matchSelection(cells, grid, placed, found) {
    if (cells.length < 2 || !inGrid(cells, grid.length)) return null;
    const fwd = cells.map(({ r, c }) => grid[r][c]).join('');
    const rev = [...fwd].reverse().join('');
    const same = (x, y) => x.length === y.length && x.every((p, i) => p.r === y[i].r && p.c === y[i].c);
    for (const pw of placed) {
      if (found.includes(pw.word)) continue;
      if (pw.word === fwd && same(cells, pw.cells)) return pw.word;
      if (pw.word === rev && same([...cells].reverse(), pw.cells)) return pw.word;
    }
    // A word can also appear by accident in the filler; accept it if the letters match.
    for (const pw of placed) if (!found.includes(pw.word) && (pw.word === fwd || pw.word === rev)) return pw.word;
    return null;
  }

  // ── Hints ─────────────────────────────────────────────
  // Each hint reveals one more letter of a word: first letter, then the second
  // (which shows the direction). Words with nothing revealed are hinted first.
  function nextHint(placed, found, hints, rnd = Math.random) {
    const open = placed.filter(p => !found.includes(p.word));
    if (!open.length) return null;
    const level = w => hints[w] || 0;
    const min = Math.min(...open.map(p => level(p.word)));
    if (min >= 2) return null;
    const pool = open.filter(p => level(p.word) === min);
    const pick = pool[Math.floor(rnd() * pool.length)];
    return { word: pick.word, level: min + 1 };
  }
  function hintedCells(placed, found, hints) {
    const out = [];
    for (const p of placed) {
      const lv = hints[p.word] || 0;
      if (!lv || found.includes(p.word)) continue;
      for (let i = 0; i < Math.min(lv, p.cells.length); i++) out.push({ ...p.cells[i], word: p.word, first: i === 0 });
    }
    return out;
  }

  // ── Profile (persistent stats and settings) ───────────
  const THEMES = ['auto', 'meadow', 'autumn', 'blossom', 'night'];
  function sanitizeProfile(raw) {
    const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const int = v => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    const s = obj(p.settings), st = obj(p.stats), bt = obj(st.bestTime);
    const dailyDone = {};
    for (const [k, v] of Object.entries(obj(p.dailyDone))) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
      dailyDone[k] = { time: int(v.time), hints: int(v.hints), streak: int(v.streak), difficulty: DIFF_NAMES.includes(v.difficulty) ? v.difficulty : weekdayDifficulty(k) };
    }
    return {
      dayStreak: int(p.dayStreak),
      bestStreak: int(p.bestStreak),           // best word streak (in a row without a miss)
      bestDayStreak: Math.max(int(p.bestDayStreak), int(p.dayStreak)),
      totalDone: int(p.totalDone),
      lastPlay: typeof p.lastPlay === 'string' ? p.lastPlay : '',
      dailyDone,
      stats: {
        wordsFound: int(st.wordsFound),
        hintsUsed: int(st.hintsUsed),
        bestTime: Object.fromEntries(DIFF_NAMES.map(d => [d, int(bt[d]) || null])),
        winsByDiff: Object.fromEntries(DIFF_NAMES.map(d => [d, int(obj(st.winsByDiff)[d])])),
      },
      settings: {
        // v1.1 stored a pixel size (13–26, default 19); convert it to a scale.
        fontScale: Number.isFinite(s.fontScale) && s.fontScale >= 0.8 && s.fontScale <= 1.4 ? s.fontScale
          : Number.isFinite(s.fontSize) ? Math.min(1.4, Math.max(0.8, Math.round((s.fontSize / 19) * 10) / 10)) : 1,
        difficulty: DIFF_NAMES.includes(s.difficulty) ? s.difficulty : 'easy',
        mode: s.mode === 'daily' ? 'daily' : 'free',
        theme: THEMES.includes(s.theme) ? s.theme : 'auto',
        sound: s.sound !== false,
        haptics: s.haptics !== false,
        zen: s.zen === true,
        reminder: s.reminder === true,
        reminderTime: /^\d{2}:\d{2}$/.test(s.reminderTime || '') ? s.reminderTime : '09:00',
        lastCat: typeof s.lastCat === 'string' ? s.lastCat : '',
      },
    };
  }

  // The day streak shown to the player: it lapses if yesterday's daily was missed.
  function currentDayStreak(profile, today) {
    if (profile.lastPlay === today || profile.lastPlay === addDays(today, -1)) return profile.dayStreak;
    return 0;
  }

  // Records a finished puzzle. Returns { counted, newBest } or { counted:false } when
  // today's daily was already scored.
  function recordWin(profile, { mode, difficulty, time, hints, today, zen }) {
    if (mode === 'daily') {
      if (profile.dailyDone[today]) return { counted: false };
      profile.dayStreak = profile.lastPlay === addDays(today, -1) ? profile.dayStreak + 1 : (profile.lastPlay === today ? profile.dayStreak : 1);
      profile.lastPlay = today;
      profile.bestDayStreak = Math.max(profile.bestDayStreak, profile.dayStreak);
      profile.dailyDone[today] = { time, hints, difficulty, streak: profile.dayStreak };
    }
    profile.totalDone++;
    profile.stats.winsByDiff[difficulty]++;
    let newBest = false;
    if (!zen) {
      const b = profile.stats.bestTime[difficulty];
      if (!b || time < b) { profile.stats.bestTime[difficulty] = time; newBest = true; }
    }
    return { counted: true, newBest };
  }

  // ── Saved game ────────────────────────────────────────
  function validGame(g, mode, today) {
    if (!g || typeof g !== 'object') return null;
    if (g.v === 1) g = migrateGameV1(g);
    if (g.v !== GAME_VERSION) return null;
    if (!Array.isArray(g.grid) || !Array.isArray(g.placed) || !g.placed.length) return null;
    const n = g.grid.length;
    if (!DIFF_NAMES.includes(g.difficulty) || n !== DIFFS[g.difficulty].size) return null;
    if (!g.grid.every(row => Array.isArray(row) && row.length === n && row.every(ch => /^[A-Z]$/.test(ch)))) return null;
    if (!g.placed.every(p => p && typeof p.word === 'string' && Array.isArray(p.cells) && p.cells.length === p.word.length && inGrid(p.cells, n))) return null;
    if (mode === 'daily' && g.date !== today) return null;
    const words = new Set(g.placed.map(p => p.word));
    return {
      v: GAME_VERSION, date: g.date, cat: typeof g.cat === 'string' ? g.cat : '', difficulty: g.difficulty,
      grid: g.grid, placed: g.placed,
      found: (Array.isArray(g.found) ? g.found : []).filter(w => words.has(w)),
      hints: Object.fromEntries(Object.entries(g.hints && typeof g.hints === 'object' ? g.hints : {}).filter(([w, l]) => words.has(w) && (l === 1 || l === 2))),
      hintsLeft: Number.isInteger(g.hintsLeft) && g.hintsLeft >= 0 && g.hintsLeft <= HINTS_PER_PUZZLE ? g.hintsLeft : HINTS_PER_PUZZLE,
      hintsUsed: Number.isInteger(g.hintsUsed) ? g.hintsUsed : 0,
      timerSec: Number.isFinite(g.timerSec) && g.timerSec >= 0 ? Math.floor(g.timerSec) : 0,
      wordStreak: g.wordStreak | 0, bestWordStreak: g.bestWordStreak | 0,
    };
  }
  function migrateGameV1(g) {
    const hints = {};
    (Array.isArray(g.hinted) ? g.hinted : []).forEach(w => { hints[w] = 1; });
    const used = HINTS_PER_PUZZLE - (Number.isInteger(g.hintsLeft) ? g.hintsLeft : HINTS_PER_PUZZLE);
    return { ...g, v: GAME_VERSION, hints, hintsUsed: Math.max(0, used) };
  }

  // ── Sharing ───────────────────────────────────────────
  const fmtTime = s => Math.floor(s / 60) + ':' + pad(s % 60);
  function shareText({ key, difficulty, time, hints, streak, zen }) {
    const d = parseKey(key).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const label = difficulty[0].toUpperCase() + difficulty.slice(1);
    const parts = [`🍃 Leafy Word Search: Daily ${d} (${label})`, zen ? '🧘 Zen mode' : `⏱ ${fmtTime(time)}`, `💡 ${hints} hint${hints === 1 ? '' : 's'}`];
    if (streak > 1) parts.push(`🔥 ${streak}-day streak`);
    return parts.join('\n');
  }

  const api = {
    DIFFS, DIFF_NAMES, HINTS_PER_PUZZLE, GAME_VERSION, THEMES,
    dateKey, parseKey, addDays, dateSeed, seededRNG, shuffle, fitting,
    weekdayDifficulty, getDailyPuzzle, getFreePuzzle, makeGrid, lineBetween, inGrid, matchSelection,
    nextHint, hintedCells, sanitizeProfile, currentDayStreak, recordWin, validGame, shareText, fmtTime,
  };
  root.LeafyEngine = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
