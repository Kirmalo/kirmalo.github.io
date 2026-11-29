// Leafy Word Search: UI. Game rules live in engine.js; native features in native.js.
(function () {
  'use strict';
  const E = window.LeafyEngine, WORDS = window.LEAFY_WORDS, N = window.LeafyNative;
  const APP_VERSION = '2.0';
  const PROFILE_KEY = 'leafy_v1', GAME_KEY = 'leafy_game_v1';
  const $ = id => document.getElementById(id);
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Storage ───────────────────────────────────────────
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } };
  const PROF = E.sanitizeProfile(read(PROFILE_KEY));
  const SET = PROF.settings;
  let GAMES = read(GAME_KEY); if (!GAMES || typeof GAMES !== 'object' || Array.isArray(GAMES)) GAMES = {};
  const saveProfile = () => write(PROFILE_KEY, PROF);

  // ── State ─────────────────────────────────────────────
  const S = {
    mode: 'free', today: E.dateKey(), difficulty: 'easy', cat: '', grid: [], placed: [], found: [], hints: {},
    hintsLeft: E.HINTS_PER_PUZZLE, hintsUsed: 0, timerSec: 0, wordStreak: 0, bestWordStreak: 0,
    paused: false, over: true, n: 0, cells: [], justFound: null,
  };
  const sel = { active: false, anchor: null, cells: [], pointerId: null, last: null };
  const kb = { focus: { r: 0, c: 0 }, anchor: null };

  function snapshot() {
    return { v: E.GAME_VERSION, date: S.today, cat: S.cat, difficulty: S.difficulty, grid: S.grid, placed: S.placed,
      found: S.found, hints: S.hints, hintsLeft: S.hintsLeft, hintsUsed: S.hintsUsed, timerSec: S.timerSec,
      wordStreak: S.wordStreak, bestWordStreak: S.bestWordStreak };
  }
  function saveGame() {
    if (!S.grid.length) return;
    if (S.over) delete GAMES[S.mode]; else GAMES[S.mode] = snapshot();
    write(GAME_KEY, GAMES);
  }

  // ── Small UI helpers ──────────────────────────────────
  let toastT;
  function toast(msg, ms = 2200) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
  }
  function announce(msg) { const a = $('announcer'); a.textContent = ''; setTimeout(() => { a.textContent = msg; }, 40); }
  function feedback(kind) {
    if (SET.sound) N.sound(kind);
    if (SET.haptics) N.haptic(kind === 'combo' ? 'found' : kind);
  }
  const svgEl = (tag, attrs) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
  const iconUse = id => { const s = svgEl('svg', {}); s.appendChild(svgEl('use', { href: '#' + id })); return s; };

  // ── Theme ─────────────────────────────────────────────
  const THEME_INFO = {
    auto: { label: 'Auto', icon: '🌗', sw: 'linear-gradient(135deg,#f4f1e8 50%,#18241c 50%)' },
    meadow: { label: 'Meadow', icon: '🌿', sw: '#e9efdc' },
    autumn: { label: 'Autumn', icon: '🍂', sw: '#f1dfc9' },
    blossom: { label: 'Blossom', icon: '🌸', sw: '#f6e0e6' },
    night: { label: 'Night', icon: '🌙', sw: '#18241c' },
  };
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    document.documentElement.dataset.theme = SET.theme;
    const dark = SET.theme === 'night' || (SET.theme === 'auto' && darkQuery.matches);
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    document.querySelector('meta[name="theme-color"]').setAttribute('content', bg || '#f4f1e8');
    N.setBarsDark(dark);
  }
  darkQuery.addEventListener && darkQuery.addEventListener('change', applyTheme);

  // ── Layout ────────────────────────────────────────────
  function layout() {
    if (!S.n) return;
    const card = document.querySelector('.grid-card');
    const avail = Math.min(card.clientWidth - 20, 600);
    const cell = Math.max(18, Math.min(46, Math.floor(avail / S.n)));
    const g = $('grid');
    g.style.setProperty('--n', S.n);
    g.style.setProperty('--cell', cell + 'px');
    g.style.setProperty('--fs', SET.fontScale);
    const m = $('marks');
    m.setAttribute('viewBox', `0 0 ${S.n} ${S.n}`);
  }
  window.addEventListener('resize', layout);

  // ── Rendering ─────────────────────────────────────────
  function buildGrid() {
    const g = $('grid'); g.replaceChildren();
    S.cells = [];
    for (let r = 0; r < S.n; r++) {
      const row = document.createElement('div'); row.setAttribute('role', 'row'); row.style.display = 'contents';
      S.cells.push([]);
      for (let c = 0; c < S.n; c++) {
        const d = document.createElement('div');
        d.className = 'cell'; d.setAttribute('role', 'gridcell');
        d.dataset.r = r; d.dataset.c = c; d.tabIndex = -1;
        d.textContent = S.grid[r][c];
        d.setAttribute('aria-label', `${S.grid[r][c]}, row ${r + 1}, column ${c + 1}`);
        row.appendChild(d); S.cells[r].push(d);
      }
      g.appendChild(row);
    }
    kb.focus = { r: 0, c: 0 }; kb.anchor = null;
    S.cells[0][0].tabIndex = 0;
  }

  const foundColor = i => `var(--w${i % 6})`;
  function capsule(cells, cls, color) {
    const a = cells[0], b = cells[cells.length - 1];
    const x0 = a.c + 0.5, y0 = a.r + 0.5, x1 = b.c + 0.5, y1 = b.r + 0.5;
    const p = svgEl('path', { d: `M${x0} ${y0}L${x1} ${y1}`, class: cls });
    if (color) p.style.stroke = color;
    p.style.setProperty('--len', Math.hypot(x1 - x0, y1 - y0) + 0.01);
    return p;
  }
  function renderMarks() {
    const m = $('marks'); m.replaceChildren();
    S.found.forEach((w, i) => {
      const pw = S.placed.find(p => p.word === w); if (!pw) return;
      m.appendChild(capsule(pw.cells, 'cap' + (w === S.justFound && !reducedMotion() ? ' new' : ''), foundColor(i)));
    });
    for (const h of E.hintedCells(S.placed, S.found, S.hints)) {
      m.appendChild(svgEl('circle', { cx: h.c + 0.5, cy: h.r + 0.5, r: 0.42, class: 'hint' + (h.first ? ' first' : '') }));
    }
    const cur = sel.active ? sel.cells : kb.anchor ? clipLine(kb.anchor, kb.focus) : [];
    if (cur.length > 1) m.appendChild(capsule(cur, 'sel'));
    else if (cur.length === 1) m.appendChild(svgEl('circle', { cx: cur[0].c + 0.5, cy: cur[0].r + 0.5, r: 0.4, fill: 'var(--sel)' }));
    // cell classes
    const foundSet = new Set(), selSet = new Set(cur.map(x => x.r + ',' + x.c)), hintSet = new Set();
    S.placed.forEach(p => { if (S.found.includes(p.word)) p.cells.forEach(x => foundSet.add(x.r + ',' + x.c)); });
    E.hintedCells(S.placed, S.found, S.hints).forEach(x => hintSet.add(x.r + ',' + x.c));
    for (let r = 0; r < S.n; r++) for (let c = 0; c < S.n; c++) {
      const k = r + ',' + c, el = S.cells[r][c];
      el.classList.toggle('found', foundSet.has(k));
      el.classList.toggle('sel', selSet.has(k));
      el.classList.toggle('hint', hintSet.has(k) && !foundSet.has(k));
      el.classList.toggle('focus-anchor', !!kb.anchor && kb.anchor.r === r && kb.anchor.c === c);
    }
  }
  function renderWords() {
    const ul = $('word-list'); ul.replaceChildren();
    const order = [...S.placed].sort((a, b) => a.word.localeCompare(b.word));
    for (const pw of order) {
      const li = document.createElement('li');
      const fi = S.found.indexOf(pw.word);
      li.className = 'word' + (fi >= 0 ? ' found' : '') + (S.hints[pw.word] ? ' hinted' : '') + (pw.word === S.justFound ? ' pop' : '');
      if (fi >= 0) li.style.setProperty('--wc', foundColor(fi));
      const dot = document.createElement('span'); dot.className = 'dot'; dot.appendChild(iconUse('i-check'));
      li.append(dot, document.createTextNode(pw.word));
      li.setAttribute('aria-label', pw.word + (fi >= 0 ? ', found' : ''));
      ul.appendChild(li);
    }
  }
  function renderStatus() {
    const total = S.placed.length, found = S.found.length;
    $('found-count').textContent = found;
    $('total-count').textContent = total;
    $('timer').textContent = E.fmtTime(S.timerSec);
    $('hints-left').textContent = S.hintsLeft;
    $('word-streak').textContent = S.wordStreak;
    $('stat-combo').classList.toggle('hot', S.wordStreak >= 3);
    $('progress-bar').style.width = total ? (found / total * 100) + '%' : '0';
    $('words-left').textContent = total ? `${total - found} left` : '';
    $('cat-chip').textContent = S.cat;
    $('btn-hint').disabled = S.over || S.hintsLeft <= 0;
    document.querySelectorAll('#diff button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.diff === SET.difficulty)));
    renderHeader();
  }
  function renderHeader() {
    const ds = E.currentDayStreak(PROF, S.today);
    $('day-streak').textContent = ds;
    $('day-streak-badge').classList.toggle('cold', ds === 0);
    $('day-streak-badge').title = ds ? `${ds}-day streak` : 'Solve the daily puzzle to start a streak';
  }
  function renderAll() { renderMarks(); renderWords(); renderStatus(); }

  // ── Timer ─────────────────────────────────────────────
  let tick = null;
  function startTimer() {
    clearInterval(tick);
    tick = setInterval(() => {
      const today = E.dateKey();
      if (today !== S.today) { S.today = today; renderHeader(); if (S.mode === 'daily' && (S.over || document.body.classList.contains('daily-locked'))) setMode('daily'); }
      if (S.paused || S.over || document.hidden) return;
      S.timerSec++;
      if (!SET.zen) $('timer').textContent = E.fmtTime(S.timerSec);
      if (S.timerSec % 5 === 0) saveGame();
    }, 1000);
  }

  // ── Puzzles and modes ─────────────────────────────────
  function loadPuzzle(g) {
    Object.assign(S, {
      cat: g.cat, difficulty: g.difficulty, grid: g.grid, placed: g.placed, found: [...g.found], hints: { ...g.hints },
      hintsLeft: g.hintsLeft, hintsUsed: g.hintsUsed, timerSec: g.timerSec, wordStreak: g.wordStreak, bestWordStreak: g.bestWordStreak,
      n: g.grid.length, paused: false, over: false, justFound: null,
    });
    sel.active = false; sel.cells = [];
    buildGrid(); layout(); setPaused(false, true); renderAll(); startTimer(); saveGame();
  }
  function freshPuzzle() {
    const today = (S.today = E.dateKey());
    const p = S.mode === 'daily' ? E.getDailyPuzzle(today, WORDS) : E.getFreePuzzle(SET.difficulty, WORDS, Math.random, SET.lastCat);
    if (S.mode === 'free') { SET.lastCat = p.cat; saveProfile(); }
    loadPuzzle({ ...p, found: [], hints: {}, hintsLeft: E.HINTS_PER_PUZZLE, hintsUsed: 0, timerSec: 0, wordStreak: 0, bestWordStreak: 0 });
  }
  function setMode(m) {
    if (S.grid.length && !S.over) saveGame();
    S.mode = m; S.today = E.dateKey();
    SET.mode = m; saveProfile();
    document.querySelector('.modes').dataset.mode = m;
    $('tab-free').setAttribute('aria-selected', String(m === 'free'));
    $('tab-daily').setAttribute('aria-selected', String(m === 'daily'));
    document.body.classList.toggle('mode-daily', m === 'daily');
    document.body.classList.remove('daily-locked');
    $('daily-done').hidden = true;
    closeDialog($('dlg-win'));
    if (m === 'daily' && PROF.dailyDone[S.today]) return lockDaily();
    const saved = E.validGame(GAMES[m], m, S.today);
    if (saved) loadPuzzle(saved); else freshPuzzle();
  }
  function lockDaily() {
    clearInterval(tick); startTimer(); // keep the date-rollover check running
    S.over = true;
    const rec = PROF.dailyDone[S.today];
    document.body.classList.add('daily-locked');
    $('daily-done').hidden = false;
    const hints = rec.hints ? ` with ${rec.hints} hint${rec.hints === 1 ? '' : 's'}` : ' without hints';
    $('daily-done-text').textContent = `You solved it in ${E.fmtTime(rec.time)}${hints}. Come back tomorrow for a new one.`;
    const now = new Date(), mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const mins = Math.max(1, Math.round((mid - now) / 60000));
    $('daily-next').textContent = `Next puzzle in ${Math.floor(mins / 60)}h ${mins % 60}m`;
    renderHeader();
  }

  let confirmNewAt = 0;
  function requestNew(fn) {
    if (S.over || !S.found.length || Date.now() - confirmNewAt < 3000) { confirmNewAt = 0; fn(); return; }
    confirmNewAt = Date.now();
    toast('Tap again to start a new puzzle');
  }

  // ── Selection ─────────────────────────────────────────
  function clipLine(a, b) {
    const out = [];
    for (const x of E.lineBetween(a, b)) { if (x.r < 0 || x.c < 0 || x.r >= S.n || x.c >= S.n) break; out.push(x); }
    return out;
  }
  function cellFromPoint(x, y) {
    const rect = $('grid').getBoundingClientRect();
    const cs = rect.width / S.n;
    const clamp = v => Math.max(0, Math.min(S.n - 1, v));
    return { r: clamp(Math.floor((y - rect.top) / cs)), c: clamp(Math.floor((x - rect.left) / cs)) };
  }
  const wrap = $('grid-wrap');
  wrap.addEventListener('pointerdown', e => {
    if (S.paused || S.over || !S.n || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const c = cellFromPoint(e.clientX, e.clientY);
    Object.assign(sel, { active: true, anchor: c, cells: [c], pointerId: e.pointerId, last: c });
    kb.anchor = null;
    try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    renderMarks();
  });
  wrap.addEventListener('pointermove', e => {
    if (!sel.active || e.pointerId !== sel.pointerId) return;
    const c = cellFromPoint(e.clientX, e.clientY);
    if (sel.last && c.r === sel.last.r && c.c === sel.last.c) return;
    sel.last = c; sel.cells = clipLine(sel.anchor, c);
    renderMarks();
  });
  function endPointer(e, cancel) {
    if (!sel.active || e.pointerId !== sel.pointerId) return;
    sel.active = false;
    const cells = sel.cells; sel.cells = [];
    if (cancel) renderMarks(); else commit(cells);
  }
  wrap.addEventListener('pointerup', e => endPointer(e, false));
  wrap.addEventListener('pointercancel', e => endPointer(e, true));

  // Keyboard: arrows move, Enter/Space marks the first and last letter, Esc cancels.
  $('grid').addEventListener('keydown', e => {
    if (S.paused || S.over) return;
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dr, dc] = moves[e.key];
      moveFocus(Math.max(0, Math.min(S.n - 1, kb.focus.r + dr)), Math.max(0, Math.min(S.n - 1, kb.focus.c + dc)));
      if (kb.anchor) renderMarks();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!kb.anchor) { kb.anchor = { ...kb.focus }; announce(`Start at ${S.grid[kb.focus.r][kb.focus.c]}. Move to the last letter and press Enter.`); renderMarks(); }
      else { const cells = clipLine(kb.anchor, kb.focus); kb.anchor = null; commit(cells); }
    } else if (e.key === 'Escape' && kb.anchor) { kb.anchor = null; renderMarks(); announce('Selection cancelled'); }
  });
  function moveFocus(r, c) {
    S.cells[kb.focus.r][kb.focus.c].tabIndex = -1;
    kb.focus = { r, c };
    const el = S.cells[r][c]; el.tabIndex = 0; el.focus();
  }

  function commit(cells) {
    if (cells.length < 2) { renderMarks(); return; }
    const word = E.matchSelection(cells, S.grid, S.placed, S.found);
    if (word) return onFound(word);
    if (cells.length >= 3) {
      if (!SET.zen && S.wordStreak > 0) toast('Run reset: keep looking 🍃');
      if (!SET.zen) S.wordStreak = 0;
      feedback('miss');
    }
    renderMarks(); renderStatus();
  }

  const COMBOS = [[10, 'Word master 👑'], [7, 'Legendary 🏆'], [5, 'Unstoppable 🌟'], [4, 'On fire 🔥'], [3, 'Triple 🔥'], [2, 'Double ⚡']];
  function onFound(word) {
    S.found.push(word); S.justFound = word;
    S.wordStreak++; S.bestWordStreak = Math.max(S.bestWordStreak, S.wordStreak);
    if (!SET.zen && S.wordStreak > PROF.bestStreak) PROF.bestStreak = S.wordStreak;
    PROF.stats.wordsFound++;
    saveProfile();
    renderAll();
    const done = S.found.length === S.placed.length;
    announce(`Found ${word}. ${S.found.length} of ${S.placed.length}.`);
    const combo = !SET.zen && COMBOS.find(([n]) => S.wordStreak >= n);
    if (combo && !done) { showCombo(combo[1]); feedback('combo'); } else if (!done) feedback('found');
    S.justFound = null;
    if (done) finish(); else saveGame();
  }
  let comboT;
  function showCombo(text) {
    const el = $('combo'); el.textContent = text; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(comboT); comboT = setTimeout(() => el.classList.remove('show'), 1500);
  }

  // ── Hints ─────────────────────────────────────────────
  function useHint() {
    if (S.paused || S.over) return;
    if (S.hintsLeft <= 0) return toast('No hints left for this puzzle 🌿');
    const h = E.nextHint(S.placed, S.found, S.hints);
    if (!h) return toast('Nothing left to hint');
    S.hints[h.word] = h.level; S.hintsLeft--; S.hintsUsed++;
    PROF.stats.hintsUsed++; saveProfile();
    if (!SET.zen) S.wordStreak = 0;
    feedback('hint');
    const msg = h.level === 1 ? `${h.word} starts at the glowing letter` : `${h.word}: the next letter shows the direction`;
    toast(msg, 2800); announce(msg);
    renderAll(); saveGame();
  }

  // ── Pause ─────────────────────────────────────────────
  function setPaused(p, quiet) {
    if (S.over && p) return;
    S.paused = p;
    sel.active = false; sel.cells = []; kb.anchor = null;
    $('paused-cover').hidden = !p;
    const b = $('btn-pause');
    b.replaceChildren(iconUse(p ? 'i-play' : 'i-pause'), Object.assign(document.createElement('span'), { textContent: p ? 'Resume' : 'Pause' }));
    b.setAttribute('aria-pressed', String(p));
    $('btn-hint').disabled = p || S.over || S.hintsLeft <= 0;
    if (S.n) renderMarks();
    if (!quiet) announce(p ? 'Paused' : 'Resumed');
    saveGame();
  }

  // ── Win ───────────────────────────────────────────────
  function finish() {
    S.over = true;
    const res = E.recordWin(PROF, { mode: S.mode, difficulty: S.difficulty, time: S.timerSec, hints: S.hintsUsed, today: S.today, zen: SET.zen });
    saveProfile(); saveGame();
    renderStatus();
    setTimeout(() => showWin(res), reducedMotion() ? 50 : 650);
  }
  const WIN_LINES = ['Sharp eyes!', 'Your word garden is blooming.', 'A true word explorer.', 'Every leaf turned.', 'Calm, clever and complete.'];
  function showWin(res) {
    const daily = S.mode === 'daily';
    $('win-art').textContent = daily ? '🌞' : S.hintsUsed === 0 ? '🏆' : '🌿';
    $('win-title').textContent = daily ? "Today's puzzle solved!" : 'Puzzle complete!';
    $('win-sub').textContent = `${S.cat} · ${S.difficulty[0].toUpperCase() + S.difficulty.slice(1)} · ${WIN_LINES[Math.floor(Math.random() * WIN_LINES.length)]}`;
    $('win-time').textContent = SET.zen ? '🧘' : E.fmtTime(S.timerSec);
    $('win-best').hidden = !(res.newBest && !SET.zen && PROF.totalDone > 1);
    $('win-hints').textContent = S.hintsUsed;
    $('win-combo').textContent = S.bestWordStreak;
    $('win-day').textContent = E.currentDayStreak(PROF, S.today);
    $('win-total').textContent = PROF.totalDone;
    const btns = $('win-btns'); btns.replaceChildren();
    const mk = (label, cls, icon, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; if (icon) b.appendChild(iconUse(icon)); b.append(label); b.addEventListener('click', fn); btns.appendChild(b); return b; };
    if (daily) {
      mk('Share', 'btn-primary', 'i-share', shareDaily);
      mk('Free Play', '', null, () => { closeDialog($('dlg-win')); setMode('free'); });
    } else {
      mk('Next puzzle', 'btn-primary', 'i-new', () => { closeDialog($('dlg-win')); freshPuzzle(); });
      mk('Close', '', null, () => closeDialog($('dlg-win')));
    }
    burst();
    feedback('win');
    openDialog($('dlg-win'));
    setTimeout(() => btns.firstChild && btns.firstChild.focus({ focusVisible: document.body.classList.contains('kbd') }), 50);
  }
  $('dlg-win').addEventListener('close', () => { if (S.mode === 'daily' && PROF.dailyDone[S.today]) lockDaily(); });
  function burst() {
    const b = $('win-burst'); b.replaceChildren();
    if (reducedMotion()) return;
    for (let i = 0; i < 26; i++) {
      const leaf = document.createElement('i');
      leaf.style.left = Math.random() * 100 + '%';
      leaf.style.setProperty('--x', (Math.random() * 160 - 80) + 'px');
      leaf.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      leaf.style.setProperty('--d', (1.8 + Math.random() * 1.4) + 's');
      leaf.style.setProperty('--delay', (Math.random() * 0.5) + 's');
      b.appendChild(leaf);
    }
  }
  async function shareDaily() {
    const rec = PROF.dailyDone[S.today]; if (!rec) return;
    const text = E.shareText({ key: S.today, difficulty: rec.difficulty, time: rec.time, hints: rec.hints, streak: E.currentDayStreak(PROF, S.today), zen: SET.zen });
    const r = await N.share(text);
    if (r === 'copied') toast('Result copied, paste it anywhere');
    else if (r === 'failed') toast("Couldn't share right now");
  }

  // ── Dialogs ───────────────────────────────────────────
  function openDialog(d) { if (!d.open) { d.showModal(); } }
  function closeDialog(d) { if (d.open) d.close(); }
  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d) closeDialog(d); }); // backdrop
    d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeDialog(d)));
  });

  function openStats() {
    const today = S.today;
    const items = [
      [PROF.totalDone, 'solved'], [E.currentDayStreak(PROF, today), 'day streak'], [PROF.bestDayStreak, 'best streak'],
      [PROF.bestStreak, 'best run'], [PROF.stats.wordsFound, 'words found'], [Object.keys(PROF.dailyDone).length, 'dailies'],
    ];
    $('stat-grid').replaceChildren(...items.map(([v, l]) => { const d = document.createElement('div'); d.append(Object.assign(document.createElement('b'), { textContent: v }), Object.assign(document.createElement('span'), { textContent: l })); return d; }));
    $('best-times').replaceChildren(...E.DIFF_NAMES.map(d => {
      const el = document.createElement('div'); const t = PROF.stats.bestTime[d];
      el.append(Object.assign(document.createElement('b'), { textContent: t ? E.fmtTime(t) : '–' }), Object.assign(document.createElement('span'), { textContent: d }));
      return el;
    }));
    const cal = $('calendar'); cal.replaceChildren();
    ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(x => cal.appendChild(Object.assign(document.createElement('div'), { className: 'dow', textContent: x })));
    const start = E.addDays(today, -27);
    for (let i = 0; i < E.parseKey(start).getDay(); i++) cal.appendChild(document.createElement('div'));
    for (let i = 0; i < 28; i++) {
      const k = E.addDays(start, i), rec = PROF.dailyDone[k];
      const d = document.createElement('div');
      d.className = 'day' + (rec ? ' done' : '') + (k === today ? ' today' : '');
      d.textContent = E.parseKey(k).getDate();
      d.title = rec ? `${k}: solved in ${E.fmtTime(rec.time)}` : `${k}: not solved`;
      d.setAttribute('aria-label', d.title);
      cal.appendChild(d);
    }
    openDialog($('dlg-stats'));
  }

  function buildSettings() {
    const row = $('theme-row'); row.replaceChildren();
    row.setAttribute('role', 'radiogroup');
    for (const t of E.THEMES) {
      const info = THEME_INFO[t];
      const b = document.createElement('button');
      b.className = 'theme-opt'; b.setAttribute('role', 'radio'); b.dataset.theme = t;
      const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = info.sw; sw.textContent = info.icon;
      b.append(sw, info.label);
      b.addEventListener('click', () => { SET.theme = t; saveProfile(); applyTheme(); syncSettings(); });
      row.appendChild(b);
    }
    $('set-font').addEventListener('input', e => { SET.fontScale = Math.round(parseFloat(e.target.value) * 10) / 10; saveProfile(); layout(); });
    $('set-zen').addEventListener('change', e => { SET.zen = e.target.checked; saveProfile(); applyZen(); });
    $('set-sound').addEventListener('change', e => { SET.sound = e.target.checked; saveProfile(); if (SET.sound) N.sound('found'); });
    $('set-haptics').addEventListener('change', e => { SET.haptics = e.target.checked; saveProfile(); if (SET.haptics) N.haptic('found'); });
    $('set-reminder').addEventListener('change', async e => {
      const on = e.target.checked;
      const ok = await N.setReminder(on, SET.reminderTime);
      if (on && !ok) { e.target.checked = false; toast('Allow notifications for Leafy in Android settings to get reminders', 3500); }
      SET.reminder = on && ok; saveProfile(); syncSettings();
      if (SET.reminder) toast(`Reminder set for ${SET.reminderTime} each day`);
    });
    $('set-reminder-time').addEventListener('change', async e => {
      if (!/^\d{2}:\d{2}$/.test(e.target.value)) return;
      SET.reminderTime = e.target.value; saveProfile();
      if (SET.reminder) await N.setReminder(true, SET.reminderTime);
    });
    $('app-version').textContent = 'v' + APP_VERSION;
    $('reminder-block').hidden = !N.canRemind;
    $('row-haptics').hidden = !N.isNative && !navigator.vibrate;
  }
  function syncSettings() {
    document.querySelectorAll('.theme-opt').forEach(b => b.setAttribute('aria-checked', String(b.dataset.theme === SET.theme)));
    $('set-font').value = SET.fontScale;
    $('set-zen').checked = SET.zen;
    $('set-sound').checked = SET.sound;
    $('set-haptics').checked = SET.haptics;
    $('set-reminder').checked = SET.reminder;
    $('set-reminder-time').value = SET.reminderTime;
    $('row-reminder-time').hidden = !SET.reminder;
  }
  function applyZen() {
    document.body.classList.toggle('zen', SET.zen);
    if (SET.zen) S.wordStreak = 0;
    if (S.n) renderStatus();
  }

  // ── Wiring ────────────────────────────────────────────
  $('tab-free').addEventListener('click', () => S.mode !== 'free' && setMode('free'));
  $('tab-daily').addEventListener('click', () => S.mode !== 'daily' && setMode('daily'));
  document.querySelector('.modes').addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const m = S.mode === 'free' ? 'daily' : 'free'; setMode(m); $('tab-' + m).focus(); }
  });
  document.querySelectorAll('#diff button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.diff === SET.difficulty && !S.over) return;
    requestNew(() => { SET.difficulty = b.dataset.diff; saveProfile(); freshPuzzle(); });
  }));
  $('btn-new').addEventListener('click', () => requestNew(freshPuzzle));
  $('btn-hint').addEventListener('click', useHint);
  $('btn-pause').addEventListener('click', () => setPaused(!S.paused));
  $('btn-resume').addEventListener('click', () => setPaused(false));
  $('btn-stats').addEventListener('click', openStats);
  $('btn-settings').addEventListener('click', () => { syncSettings(); openDialog($('dlg-settings')); });
  $('btn-daily-free').addEventListener('click', () => setMode('free'));
  $('btn-daily-share').addEventListener('click', shareDaily);

  // Pause when the app goes to the background; save on the way out.
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!S.over) setPaused(true, true); saveGame(); } });
  window.addEventListener('pagehide', saveGame);
  N.onPause(() => { if (!S.over) setPaused(true, true); saveGame(); });

  // Android back: close an open sheet, else press twice to exit.
  let backAt = 0;
  N.onBack(() => {
    const open = [...document.querySelectorAll('dialog')].find(d => d.open);
    if (open) return closeDialog(open);
    if (Date.now() - backAt < 2000) { saveGame(); N.exit(); return; }
    backAt = Date.now(); toast('Press back again to exit');
  });

  // Show focus rings only once someone uses the keyboard.
  window.addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) document.body.classList.add('kbd'); });
  window.addEventListener('pointerdown', () => document.body.classList.remove('kbd'));

  // ── Start ─────────────────────────────────────────────
  saveProfile(); // writes the migrated/sanitised profile
  applyTheme();
  buildSettings();
  applyZen();
  S.difficulty = SET.difficulty;
  setMode(SET.mode);
})();
