/* Своя игра волонтёра — онлайн-версия, каждый играет сам за себя.
 * Страницы: игрок (адрес сайта), ведущий (#admin), экран для проектора (#screen).
 * Данные — Firebase Realtime Database (настройки в config.js). Без настроек — демо-режим в одном браузере. */
(() => {
  'use strict';

  const QUIZ = window.QUIZ;
  const CFG = window.FIREBASE_CONFIG;
  const I = window.ICONS || {};
  const BLOB = window.BLOB_PATH || '';
  const DEMO = !(CFG && CFG.databaseURL);
  const root = document.getElementById('app');
  const ROUTE = ((location.hash.replace(/^#\/?/, '').split(/[/?&]/)[0]) || 'play').toLowerCase();

  // ---------- текст ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function nb(t) { // неразрывные пробелы: тире не уезжает в начало строки, предлоги не висят
    t = String(t == null ? '' : t);
    t = t.replace(/ — /g, ' — ').replace(/(\d) (?=[^\s—])/g, '$1 ').replace(/№ ?(\d)/g, '№ $1');
    let prev;
    do { prev = t; t = t.replace(/(^|[\s «(])([А-Яа-яЁё]{1,2}) /g, '$1$2 '); } while (t !== prev);
    return t;
  }
  const T = (s) => esc(nb(s));
  const plural = (n, one, few, many) => {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    return b === 1 ? one : many;
  };
  const num = (n) => (n < 0 ? '−' : '') + Math.abs(n);
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  const bally = (n) => plural(n, 'балл', 'балла', 'баллов');
  const people = (n) => `${n} ${plural(n, 'игрок', 'игрока', 'игроков')}`;
  const clock = (ts) => (typeof ts === 'number' ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');
  const joinUrl = () => location.href.split('#')[0].split('?')[0];
  const shortUrl = () => joinUrl().replace(/^https?:\/\//, '').replace(/index\.html$/, '').replace(/\/$/, '');
  const errText = (e) => String((e && (e.code || '')) + ' ' + ((e && e.message) || e || ''));
  const denied = (e) => /PERMISSION_DENIED|permission/i.test(errText(e));

  // ---------- вопросы ----------
  const OBJ = ['violin', 'pointe', 'bust', 'capital'];
  const OBJ_ALT = { violin: 'Скрипка', pointe: 'Пуанты', bust: 'Гипсовая голова', capital: 'Гипсовая капитель' };
  const SPECIAL = { cat: 'Кот в мешке', auction: 'Аукцион', final: 'Финал' };
  const COLORS = ['lime', 'lightblue', 'green', 'navy', 'purple', 'mauve'];
  const QS = {};
  const ROWS = Math.max(...QUIZ.categories.map((c) => c.cases.length));
  QUIZ.categories.forEach((cat, ci) => cat.cases.forEach((c, qi) => {
    const value = (qi + 1) * 100;
    const id = `c${ci}-${value}`;
    QS[id] = {
      id, ci, qi, value, cat: cat.name, color: cat.color || COLORS[ci % 6], title: c.title, text: c.text,
      question: c.question || QUIZ.defaultQuestion, special: c.special || null, note: c.note || '',
      obj: OBJ[(ci + qi) % 4], rot: ((ci + qi) % 4) * 90,
    };
  }));
  QS.final = {
    id: 'final', ci: -1, qi: -1, value: 0, cat: 'Финал', color: 'navy', title: QUIZ.final.title, text: QUIZ.final.text,
    question: QUIZ.final.question, special: 'final', note: QUIZ.final.note || '', obj: 'bust', rot: 270,
  };
  const CASES_TOTAL = Object.keys(QS).length - 1;
  const modeOf = (id) => (QS[id] && QS[id].special) || 'normal';
  const isTargeted = (mode) => mode === 'cat' || mode === 'auction';

  // у каждого игрока свой цвет пятна — постоянный, считается из его id
  const PCOLORS = ['lime', 'lightblue', 'green', 'purple', 'mauve', 'navy'];
  function pcolor(uid) {
    let h = 0;
    for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PCOLORS[h % PCOLORS.length];
  }

  // ---------- хранилище: демо ----------
  const parts = (p) => String(p).split('/').filter(Boolean);
  function getAt(tree, p) {
    let n = tree;
    for (const k of parts(p)) { if (n == null || typeof n !== 'object') return null; n = n[k]; }
    return n === undefined ? null : n;
  }
  function clean(v) { // как в Firebase: null и пустые объекты не хранятся
    if (v == null) return null;
    if (typeof v !== 'object') return v;
    if (v['.sv'] === 'timestamp') return Date.now();
    const o = {};
    for (const [k, x] of Object.entries(v)) { const c = clean(x); if (c != null) o[k] = c; }
    return Object.keys(o).length ? o : null;
  }
  function setAt(tree, p, v) {
    const ks = parts(p);
    v = clean(v);
    if (!ks.length) return v || {};
    const top = tree && typeof tree === 'object' ? tree : {};
    let n = top;
    const trail = [];
    for (let i = 0; i < ks.length - 1; i++) {
      if (n[ks[i]] == null || typeof n[ks[i]] !== 'object') n[ks[i]] = {};
      trail.push([n, ks[i]]);
      n = n[ks[i]];
    }
    if (v == null) delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = v;
    for (let i = trail.length - 1; i >= 0; i--) {
      const [parent, key] = trail[i];
      if (Object.keys(parent[key]).length) break;
      delete parent[key];
    }
    return top;
  }
  function localStore() {
    const KEY = 'svoya-igra-demo';
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
    let tree = load();
    const subs = new Set();
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;
    const copy = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
    const notify = () => {
      for (const s of subs) {
        const j = JSON.stringify(getAt(tree, s.path));
        if (j !== s.last) { s.last = j; s.cb(j === 'null' ? null : JSON.parse(j)); }
      }
    };
    const reload = () => { tree = load(); notify(); };
    if (bc) bc.onmessage = reload;
    window.addEventListener('storage', (e) => { if (e.key === KEY) reload(); });
    const commit = (t) => {
      tree = t;
      try { localStorage.setItem(KEY, JSON.stringify(tree)); } catch (e) { /* приватный режим */ }
      if (bc) bc.postMessage(1);
      notify();
      return Promise.resolve();
    };
    let uid = null;
    try { uid = sessionStorage.getItem(KEY + '-uid'); } catch (e) { /* нет sessionStorage */ }
    if (!uid) {
      uid = 'demo' + Math.random().toString(36).slice(2, 10);
      try { sessionStorage.setItem(KEY + '-uid', uid); } catch (e) { /* нет sessionStorage */ }
    }
    return {
      demo: true,
      uid,
      TS: { '.sv': 'timestamp' },
      sub(path, cb) {
        if (path === '.info/connected') { cb(true); return () => {}; }
        const v = getAt(tree, path);
        const s = { path, cb, last: JSON.stringify(v) };
        subs.add(s);
        cb(copy(v));
        return () => subs.delete(s);
      },
      set: (path, v) => commit(setAt(load(), path, v)),
      update(obj) { let t = load(); for (const [p, v] of Object.entries(obj)) t = setAt(t, p, v); return commit(t); },
      remove: (path) => commit(setAt(load(), path, null)),
      get: (path) => Promise.resolve(copy(getAt(load(), path))),
      claimAdmin(pin) { return commit(setAt(load(), 'admins/' + uid, String(pin))); },
    };
  }

  // ---------- хранилище: Firebase ----------
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('script ' + src));
      document.head.appendChild(s);
    });
  }
  async function firebaseStore(cfg) {
    await loadScript('vendor/firebase.js');
    const FB = window.FB;
    const fbApp = FB.initializeApp(cfg);
    const auth = FB.initializeAuth(fbApp, { persistence: [FB.indexedDBLocalPersistence, FB.browserLocalPersistence] });
    const db = FB.getDatabase(fbApp);
    const user = await new Promise((resolve, reject) => {
      let tried = false;
      const stop = FB.onAuthStateChanged(auth, (u) => {
        if (u) { stop(); resolve(u); return; }
        if (tried) return;
        tried = true;
        FB.signInAnonymously(auth).catch((e) => { stop(); reject(e); });
      }, reject);
    });
    const at = (p) => FB.ref(db, p);
    return {
      demo: false,
      uid: user.uid,
      TS: FB.serverTimestamp(),
      sub(path, cb, onError) {
        return FB.onValue(at(path), (snap) => cb(snap.val()), (e) => { console.warn('[firebase]', path, e); if (onError) onError(e); });
      },
      set: (path, v) => FB.set(at(path), v),
      update: (obj) => FB.update(FB.ref(db), obj),
      remove: (path) => FB.remove(at(path)),
      get: (path) => FB.get(at(path)).then((snap) => snap.val()),
      claimAdmin: (pin) => FB.set(at('admins/' + user.uid), String(pin)),
    };
  }

  function explain(e) {
    const t = errText(e);
    if (/operation-not-allowed|admin-restricted/.test(t)) return 'В Firebase не включён анонимный вход: Authentication → Sign-in method → Anonymous → Enable.';
    if (/api-key|invalid-api-key/.test(t)) return 'В config.js неверный apiKey. Скопируйте firebaseConfig из консоли Firebase ещё раз.';
    if (/script vendor/.test(t)) return 'Не загрузился файл vendor/firebase.js. Проверьте, что папка vendor есть в репозитории.';
    if (/timeout/.test(t)) return 'Сервер игры не отвечает. Проверьте интернет и обновите страницу.';
    if (/network/.test(t)) return 'Нет связи с сервером. Проверьте интернет и обновите страницу.';
    if (denied(e)) return 'База не пускает. Проверьте, что правила из database.rules.json опубликованы в Firebase.';
    return 'Что-то пошло не так: ' + t.trim();
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
  // ---------- состояние ----------
  const S = {
    uid: null, state: {}, players: {}, grades: {}, answered: {}, answers: {}, bids: {}, mine: null,
    loaded: {}, connected: true, isAdmin: false, adminChecked: false, dbError: '', prevName: '',
  };
  let store = null;
  let timer = 0;
  const changed = () => { if (!timer) timer = setTimeout(() => { timer = 0; render(); }, 0); };

  const playerName = (uid) => (S.players[uid] && S.players[uid].name) || 'Игрок';
  const byName = (a, b) => playerName(a).localeCompare(playerName(b), 'ru');
  const playerIds = () => Object.keys(S.players).filter((uid) => S.players[uid] && S.players[uid].name).sort(byName);
  function totals() {
    const t = {};
    for (const uid of Object.keys(S.players)) t[uid] = 0;
    for (const q of Object.keys(S.grades)) {
      const g = S.grades[q];
      if (g && typeof g === 'object') for (const uid of Object.keys(g)) if (uid in t) t[uid] += Number(g[uid]) || 0;
    }
    return t;
  }
  const scoreOf = (uid) => totals()[uid] || 0;
  function ranking() { // игроки по убыванию баллов, при равенстве — по имени
    const t = totals();
    const list = playerIds().map((uid) => ({ uid, name: playerName(uid), color: pcolor(uid), score: t[uid] || 0 }));
    list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru'));
    let place = 0, prev = null;
    list.forEach((r, i) => { if (r.score !== prev) { place = i + 1; prev = r.score; } r.place = place; });
    return list;
  }
  const current = () => (S.state.current && QS[S.state.current.id] ? S.state.current : null);
  const curMode = (cur) => (cur && (cur.mode || modeOf(cur.id))) || 'normal';
  function bidsOf(id) { // ставки аукциона по убыванию
    const b = (S.bids && S.bids[id]) || {};
    return Object.entries(b).filter(([uid, v]) => typeof v === 'number' && S.players[uid])
      .map(([uid, v]) => ({ uid, v })).sort((x, y) => y.v - x.v || byName(x.uid, y.uid));
  }

  // ---------- общие куски разметки ----------
  const blob = (cls = '') => `<svg class="blob ${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="${BLOB}"/></svg>`;
  const pdot = (uid) => `<span class="tdot t-${pcolor(uid)}">${blob()}</span>`;
  const logo = (cls) => `<img class="${cls}" src="assets/logo.webp" alt="Московские школы искусств" width="640" height="260">`;
  function art(q, label) {
    return `<div class="art t-${q.color}" style="--rot:${q.rot}deg">
      ${blob()}${label ? `<span class="art-value">${esc(label)}</span>` : ''}
      <img class="obj obj-${q.obj}" src="assets/${q.obj}.webp" alt="${OBJ_ALT[q.obj]}">
    </div>`;
  }
  function tag(q) {
    const extra = q.special && q.special !== 'final' ? ` · ${SPECIAL[q.special].toLowerCase()}` : '';
    return `<div class="case-tag">${blob('dot')}<span>${esc(q.cat)}${q.value ? ' · ' + q.value : ''}${extra}</span></div>`;
  }
  function caseHtml(q, cls = '') {
    return `<article class="case t-${q.color} ${cls}">
      ${blob('case-blob')}
      ${tag(q)}
      <h1 class="case-title">${T(q.title)}</h1>
      <p class="case-text">${T(q.text)}</p>
      <p class="case-q">${T(q.question)}</p>
    </article>`;
  }
  const lbRow = (r, mine) => `<li class="lb-row${r.uid === mine ? ' is-me' : ''}${r.place === 1 && r.score > 0 ? ' top' : ''}">
      <span class="lb-place">${r.place}</span>
      <span class="lb-name">${pdot(r.uid)}<span><b>${esc(r.name)}</b></span></span>
      <span class="lb-score">${num(r.score)}</span></li>`;
  function lbRows(list, mine, limit = Infinity) { // длинный рейтинг обрезаем, но свою строку показываем всегда
    if (!list.length) return '<li class="lb-empty">Игроков пока нет</li>';
    let html = list.slice(0, limit).map((r) => lbRow(r, mine)).join('');
    if (list.length > limit) {
      const me = list.findIndex((r) => r.uid === mine);
      if (me >= limit) {
        html += '<li class="lb-gap">···</li>' + lbRow(list[me], mine);
        if (list.length > me + 1) html += `<li class="lb-more">и ещё ${people(list.length - me - 1)}</li>`;
      } else html += `<li class="lb-more">и ещё ${people(list.length - limit)}</li>`;
    }
    return html;
  }
  function qrSvg(text) {
    try {
      if (window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8']) window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      const q = window.qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: 'QR-код со ссылкой для игроков' }).replace('fill="black"', 'fill="#262E44"');
    } catch (e) { return ''; }
  }
  const loadingHtml = () => '<div class="center-screen"><div class="spinner" role="status" aria-label="Загрузка"></div></div>';

  // ---------- рендер с ключами: каркас перестраивается, только когда меняется экран ----------
  let mountedKey = null;
  function mount(key, html, after) {
    if (key === mountedKey) return false;
    mountedKey = key;
    root.className = 'view-' + ROUTE;
    root.innerHTML = html;
    if (after) after();
    return true;
  }
  function put(name, html) {
    root.querySelectorAll(`[data-p="${name}"]`).forEach((el) => { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } });
  }
  function part(row, name, html) {
    const el = row.querySelector(`[data-x="${name}"]`);
    if (el && el.__h !== html) { el.__h = html; el.innerHTML = html; }
  }
  let toastTimer = 0;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  const fail = (e) => toast(explain(e));
  function showErr(name, msg) { put(name, msg ? esc(msg) : ''); }

  function render() {
    if (ROUTE === 'admin') renderAdmin();
    else if (ROUTE === 'screen') renderScreen();
    else renderPlay();
    renderBanners();
  }
  function renderBanners() {
    const b = [];
    if (DEMO && ROUTE !== 'screen') {
      b.push(`<div class="banner banner-demo"><b>Демо-режим</b><span>Данные хранятся только в этом браузере: откройте игроков и ведущего (#admin) в соседних вкладках. Чтобы играть с телефонов, подключите Firebase — инструкция в README.</span></div>`);
    }
    if (!S.connected) b.push(`<div class="banner banner-off">${I.offline}<span>Нет связи с сервером. Ответ уйдёт, когда связь вернётся.</span></div>`);
    if (S.dbError) b.push(`<div class="banner banner-err"><span>${esc(S.dbError)}</span></div>`);
    const el = document.getElementById('banners');
    const html = b.join('');
    if (el.__h !== html) { el.__h = html; el.innerHTML = html; }
  }
  function fatal(msg) {
    mountedKey = 'fatal';
    root.className = 'view-' + ROUTE;
    root.innerHTML = `<div class="center-screen"><div class="card fatal">${logo('fatal-logo')}<h1>Не получилось подключиться</h1><p>${esc(msg)}</p>
      <button class="btn btn-primary" type="button" onclick="location.reload()">Обновить страницу</button></div></div>`;
  }
  // ================= ИГРОК =================
  let mineOff = null, mineFor = null;
  function watchMine() { // свой ответ на текущий кейс
    const cur = current();
    const key = cur && S.players[S.uid] ? cur.id + '/' + S.uid : null;
    if (key === mineFor) return;
    if (mineOff) mineOff();
    mineOff = null;
    mineFor = key;
    S.mine = null;
    if (key) mineOff = store.sub(`answers/${key}`, (v) => { S.mine = v; changed(); });
  }
  // черновик привязан к конкретному открытию вопроса, чтобы в новой игре не всплывали старые ответы
  const draftKey = (cur) => `svoya-igra-draft:${cur.id}:${cur.startedAt || ''}:${S.uid}`;
  const readDraft = (cur) => { try { return JSON.parse(localStorage.getItem(draftKey(cur))); } catch (e) { return null; } };
  const writeDraft = (cur, d) => { try { if (d) localStorage.setItem(draftKey(cur), JSON.stringify(d)); else localStorage.removeItem(draftKey(cur)); } catch (e) { /* нет места */ } };

  function regHtml() {
    return `<div class="reg">
      <div class="reg-hero">
        ${logo('reg-logo')}
        <div class="reg-art art t-lime" style="--rot:0deg">${blob()}<img class="obj obj-bust" src="assets/bust.webp" alt=""></div>
      </div>
      <form class="card reg-card enter" data-form="reg" novalidate>
        <p class="kicker">Квиз для волонтёров</p>
        <h1>${T(QUIZ.title)}</h1>
        <p class="sub">${T(QUIZ.subtitle)}</p>
        <label class="field"><span>Как вас зовут?</span>
          <input name="name" maxlength="40" autocomplete="name" placeholder="Имя и фамилия" required></label>
        <p class="err" data-p="regerr" role="alert"></p>
        <button class="btn btn-primary btn-lg" type="submit">Войти в игру</button>
        <p class="hint">Каждый играет сам за себя. Имя увидят ведущий и другие игроки.</p>
      </form>
    </div>`;
  }
  function playFrame(inner) {
    return `<div class="pl">
      <header class="pl-top">
        ${logo('pl-logo')}
        <div class="me" data-p="me"></div>
      </header>
      <main class="pl-main">${inner}</main>
      <footer class="pl-foot">
        <button class="btn-link" type="button" data-act="rules">${I.book}<span>Правила игры</span></button>
        <button class="btn-link" type="button" data-act="leave">${I.pen}<span>Изменить имя</span></button>
      </footer>
    </div>`;
  }
  function lobbyHtml() {
    return `<section class="card wait enter">
        <div class="wait-art">${art({ color: pcolor(S.uid), rot: 0, obj: 'bust' })}</div>
        <div class="wait-text"><h1>Ждём следующий кейс</h1><p>Как только ведущий откроет вопрос, он появится здесь.</p></div>
        <div class="wait-extra" data-p="last"></div>
      </section>
      <section class="card lb-card enter" style="animation-delay:.06s">
        <div class="card-head"><h2>Рейтинг</h2><span class="muted" data-p="pcount"></span></div>
        <ol class="lb" data-p="lb"></ol>
      </section>`;
  }
  function endedHtml() {
    return `<section class="card wait ended enter">
        <div class="wait-art">${art({ color: 'purple', rot: 90, obj: 'capital' })}</div>
        <div class="wait-text"><h1>Игра окончена</h1><p data-p="myplace"></p></div>
      </section>
      <section class="card lb-card enter" style="animation-delay:.06s">
        <div class="card-head"><h2>Итоговый рейтинг</h2></div>
        <ol class="lb" data-p="lb"></ol>
      </section>`;
  }
  function playQuestionHtml(q, cur, mode, mine) {
    let top = '';
    let bottom = '';
    if (mode === 'cat') {
      if (!cur.target) top = `<div class="callout callout-special enter">${I.cat}<div><b>Кот в мешке!</b> Ведущий выбирает, кому отдать вопрос.</div></div>`;
      else if (mine) top = `<div class="callout callout-you enter">${I.cat}<div><b>Кот в мешке достался вам!</b> Отвечаете только вы, за ${q.value}.</div></div>`;
      else top = `<div class="callout enter">${I.cat}<div>Кот в мешке: отвечает <b data-p="targetname"></b>.</div></div>`;
    }
    if (mode === 'auction') {
      if (!cur.target) {
        top = `<div class="callout callout-special enter">${I.gavel}<div><b>Аукцион!</b> Поставьте баллы: отвечает тот, кто поставит больше. Зачёт — плюс ставка, нет — минус.</div></div>`;
        bottom = bidFormHtml(q);
      } else if (mine) top = `<div class="callout callout-you enter">${I.gavel}<div><b>Вы выиграли аукцион.</b> Ставка — ${esc(cur.bet || q.value)}.</div></div>`;
      else top = `<div class="callout enter">${I.gavel}<div>Аукцион выиграл(а) <b data-p="targetname"></b>${cur.bet ? `, ставка ${esc(cur.bet)}` : ''}.</div></div>`;
    }
    if (mode === 'final') top = `<div class="callout callout-special enter">${I.flag}<div><b>Финал.</b> Поставьте часть своих баллов и напишите ответ: зачёт — плюс ставка, нет — минус.</div></div>`;
    if (cur.open && mine) bottom = answerFormHtml(mode);
    else if (mine && !(isTargeted(mode) && !cur.target)) {
      bottom = `<section class="card closed enter"><div class="closed-head">${I.lock}<span>Приём ответов закрыт</span></div><div data-p="myanswer"></div><div data-p="result"></div></section>`;
    }
    return top + caseHtml(q, 'card enter') + bottom;
  }
  function answerFormHtml(mode) {
    const bet = mode === 'final' ? `<label class="field field-bet"><span>Ваша ставка</span>
      <input name="bet" type="number" inputmode="numeric" min="0" step="50" placeholder="0"><small class="muted" data-p="betmax"></small></label>` : '';
    return `<form class="card answer enter" data-form="answer" novalidate style="animation-delay:.06s">
      <label class="field"><span>Ваш ответ</span>
        <textarea name="text" rows="6" maxlength="3000" placeholder="Напишите, как поступите на площадке"></textarea></label>
      ${bet}
      <p class="err" data-p="anserr" role="alert"></p>
      <div class="answer-row"><span class="status" data-p="status"></span>
        <button class="btn btn-primary" type="submit" data-p="sendlabel"></button></div>
      <p class="hint">Пока приём открыт, ответ можно заменить.</p>
    </form>`;
  }
  function bidFormHtml(q) {
    return `<form class="card answer bid enter" data-form="bid" novalidate style="animation-delay:.06s">
      <div class="bid-top" data-p="bidtop"></div>
      <label class="field field-bet"><span>Ваша ставка</span>
        <input name="bet" type="number" inputmode="numeric" min="${q.value}" step="50" placeholder="${q.value}"><small class="muted" data-p="bidrange"></small></label>
      <p class="err" data-p="biderr" role="alert"></p>
      <div class="answer-row"><span class="status" data-p="bidstatus"></span>
        <button class="btn btn-primary" type="submit">${I.gavel}<span>Поставить</span></button></div>
      <p class="hint">Ставку можно поднять, пока ведущий не выбрал, кто отвечает.</p>
    </form>`;
  }
  const bidMax = (q) => Math.max(q.value, scoreOf(S.uid));

  function renderPlay() {
    if (!S.loaded.players || !S.loaded.state) { mount('loading', loadingHtml()); return; }
    const p = S.players[S.uid];
    if (!p || !p.name) {
      mount('reg', regHtml(), () => { const i = root.querySelector('input[name="name"]'); if (i && S.prevName) i.value = S.prevName; });
      return;
    }
    const st = S.state;
    const cur = current();
    let key, inner;
    if (st.ended) { key = 'ended'; inner = endedHtml(); }
    else if (!cur) { key = 'lobby'; inner = lobbyHtml(); }
    else {
      const q = QS[cur.id], mode = curMode(cur);
      const mine = !isTargeted(mode) || cur.target === S.uid;
      key = ['q', cur.id, mode, cur.open ? 'open' : 'closed', cur.target || '-', mine ? 'mine' : 'watch', cur.bet || 0, cur.startedAt || 0].join(':');
      inner = playQuestionHtml(q, cur, mode, mine);
    }
    if (mount('play:' + key, playFrame(inner))) { fillAnswerForm(); fillBidForm(); }
    patchPlay();
  }
  function fillAnswerForm() {
    const f = root.querySelector('form[data-form="answer"]');
    const cur = current();
    if (!f || !cur) return;
    const d = readDraft(cur);
    if (d && d.text) { f.text.value = d.text; if (f.bet && d.bet != null) f.bet.value = d.bet; f.dataset.dirty = '1'; }
    else syncFromMine(f);
  }
  function syncFromMine(f) { // подтянуть уже отправленный ответ (например, после перезагрузки страницы)
    if (f.dataset.dirty === '1' || !S.mine || document.activeElement === f.text) return;
    if (f.text.value !== (S.mine.text || '')) f.text.value = S.mine.text || '';
    if (f.bet && S.mine.bet != null && String(f.bet.value) !== String(S.mine.bet)) f.bet.value = S.mine.bet;
  }
  function fillBidForm() {
    const f = root.querySelector('form[data-form="bid"]');
    const cur = current();
    if (!f || !cur) return;
    const q = QS[cur.id];
    const own = (S.bids[cur.id] || {})[S.uid];
    const top = bidsOf(cur.id)[0];
    f.bet.value = own || Math.min(bidMax(q), top ? top.v + 100 : q.value);
  }
  function patchPlay() {
    const p = S.players[S.uid];
    if (!p) return;
    const list = ranking();
    const row = list.find((r) => r.uid === S.uid);
    const score = row ? row.score : 0;
    put('me', `${pdot(S.uid)}<span class="me-text"><b>${esc(p.name)}</b><small>${row ? `${row.place} место из ${list.length}` : ''}</small></span><span class="me-score">${num(score)}</span>`);
    put('lb', lbRows(list, S.uid, 10));
    put('pcount', people(list.length));
    put('myplace', row ? `Вы на ${row.place} месте из ${list.length}. ${num(score)} ${bally(score)}.` : '');
    put('last', lastHtml(S.uid));
    const cur = current();
    if (!cur) return;
    const q = QS[cur.id];
    if (cur.target) put('targetname', esc(playerName(cur.target)));
    put('myanswer', S.mine
      ? `<p class="label">Ваш ответ${S.mine.bet != null ? ` · ставка ${esc(S.mine.bet)}` : ''}</p><p class="my-text">${esc(S.mine.text)}</p>`
      : '<p class="muted">Вы не успели ответить.</p>');
    const g = S.grades[cur.id] && S.grades[cur.id][S.uid];
    put('result', g != null
      ? `<div class="result ${g > 0 ? 'plus' : g < 0 ? 'minus' : 'zero'}"><span>${g > 0 ? 'Ведущий поставил вам' : g < 0 ? 'Ставка сгорела' : 'Ответ не засчитан'}</span><b>${signed(g)}</b></div>`
      : (S.mine ? '<p class="muted">Ведущий проверяет ответы…</p>' : ''));
    const f = root.querySelector('form[data-form="answer"]');
    if (f) {
      syncFromMine(f);
      put('betmax', `Можно от 0 до ${Math.max(0, score)}`);
      patchStatus(f);
    }
    if (root.querySelector('form[data-form="bid"]')) {
      const bids = bidsOf(cur.id);
      const top = bids[0];
      const own = (S.bids[cur.id] || {})[S.uid];
      put('bidtop', top
        ? `<span class="muted">Больше всех</span><b>${esc(top.uid === S.uid ? 'вы' : playerName(top.uid))}</b><span class="bid-v">${top.v}</span>`
        : '<span class="muted">Ставок пока нет — начните с ' + q.value + '</span>');
      put('bidrange', `Можно от ${q.value} до ${bidMax(q)}`);
      put('bidstatus', own ? `<span class="ok">${I.done}Ваша ставка ${own}</span>` : '');
    }
  }
  function patchStatus(f) {
    const sent = S.mine;
    const same = sent && f.text.value.trim() === (sent.text || '').trim() && (!f.bet || Number(f.bet.value || 0) === Number(sent.bet || 0));
    if (same) f.dataset.dirty = '';
    put('sendlabel', `${I.send}<span>${sent ? 'Заменить ответ' : 'Отправить'}</span>`);
    let html = '';
    if (sent && same) html = `<span class="ok">${I.done}Ответ отправлен${clock(sent.at) ? ', ' + clock(sent.at) : ''}</span>`;
    else if (sent) html = '<span class="warn">Есть правки — нажмите «Заменить ответ»</span>';
    put('status', html);
  }
  function lastHtml(uid) {
    const id = S.state.last;
    const q = id && QS[id];
    if (!q) return '';
    const g = S.grades[id] && S.grades[id][uid];
    const answered = S.answered[id] && S.answered[id][uid];
    let res;
    if (g != null) res = `<b class="${g > 0 ? 'plus' : g < 0 ? 'minus' : 'zero'}">${signed(g)}</b>`;
    else if (answered) res = '<span class="muted">без оценки</span>';
    else if (isTargeted(q.special)) return '';
    else res = '<span class="muted">без ответа</span>';
    return `<div class="last"><span class="muted">Прошлый кейс</span><span class="last-title">${T(q.title)}</span>${res}</div>`;
  }
  function openRules() {
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="rules-h">
      <button class="modal-x" type="button" data-close aria-label="Закрыть">${I.x}</button>
      <h2 id="rules-h">Правила игры</h2>
      <ol class="rules">${QUIZ.rules.map((r, i) => `<li><span class="rule-num t-${COLORS[i % 6]}">${blob()}<b>${i + 1}</b></span>
        <div><h3>${esc(r.title)}</h3><p>${T(r.text)}</p></div></li>`).join('')}</ol>
    </div>`;
    const close = () => { m.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(m);
    m.querySelector('.modal-x').focus();
  }
  async function submitReg(f) {
    const name = f.name.value.replace(/\s+/g, ' ').trim();
    if (name.length < 2) return showErr('regerr', 'Введите имя — хотя бы две буквы.');
    const taken = Object.entries(S.players).some(([u, p]) => u !== S.uid && p && String(p.name).toLowerCase() === name.toLowerCase());
    if (taken) return showErr('regerr', 'Такое имя уже есть в игре. Добавьте фамилию или её первую букву.');
    showErr('regerr', '');
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    try { await store.set(`players/${S.uid}`, { name, joinedAt: store.TS }); }
    catch (e) { showErr('regerr', explain(e)); }
    finally { btn.disabled = false; }
  }
  async function submitAnswer(f) {
    const cur = current();
    const p = S.players[S.uid];
    if (!cur || !cur.open || !p) return showErr('anserr', 'Приём ответов уже закрыт.');
    const text = f.text.value.trim();
    if (!text) return showErr('anserr', 'Напишите ответ.');
    const ans = { text, name: p.name, at: store.TS };
    if (curMode(cur) === 'final') {
      const max = Math.max(0, scoreOf(S.uid));
      const bet = Math.round(Number(f.bet.value || 0));
      if (!Number.isFinite(bet) || bet < 0) return showErr('anserr', 'Ставка — число от 0.');
      if (bet > max) return showErr('anserr', `Ставка не может быть больше ваших баллов: максимум ${max}.`);
      ans.bet = bet;
    }
    showErr('anserr', '');
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    const unlock = setTimeout(() => { btn.disabled = false; }, 1500);
    try {
      await store.update({ [`answers/${cur.id}/${S.uid}`]: ans, [`answered/${cur.id}/${S.uid}`]: true });
      f.dataset.dirty = '';
      writeDraft(cur, null);
      toast('Ответ отправлен');
    } catch (e) {
      showErr('anserr', denied(e) ? 'Приём ответов уже закрыт — ответ не принят.' : explain(e));
    } finally { clearTimeout(unlock); btn.disabled = false; patchStatus(f); }
  }
  async function submitBid(f) {
    const cur = current();
    if (!cur || curMode(cur) !== 'auction' || cur.target) return showErr('biderr', 'Торги уже закончились.');
    const q = QS[cur.id];
    const bet = Math.round(Number(f.bet.value));
    const max = bidMax(q);
    if (!Number.isFinite(bet) || bet < q.value) return showErr('biderr', `Ставка — не меньше ${q.value}.`);
    if (bet > max) return showErr('biderr', `Больше ${max} поставить нельзя: это все ваши баллы.`);
    showErr('biderr', '');
    try { await store.set(`bids/${cur.id}/${S.uid}`, bet); toast('Ставка принята'); }
    catch (e) { showErr('biderr', denied(e) ? 'Торги уже закончились — ставка не принята.' : explain(e)); }
  }

  // ================= ВЕДУЩИЙ =================
  let answersOff = null;
  async function adminInit() {
    try { if ((await store.get('admins/' + S.uid)) != null) becomeAdmin(); }
    catch (e) { /* ещё не ведущий */ }
    S.adminChecked = true;
    changed();
  }
  function becomeAdmin() {
    S.isAdmin = true;
    if (!answersOff) {
      answersOff = store.sub('answers', (v) => { S.answers = v || {}; changed(); }, (e) => {
        answersOff = null;
        S.isAdmin = false;
        S.dbError = denied(e) ? 'Нет доступа к ответам. Войдите заново по PIN ведущего.' : explain(e);
        changed();
      });
    }
    changed();
  }
  async function submitPin(f) {
    const pin = f.pin.value.trim();
    if (!pin) return showErr('pinerr', 'Введите PIN.');
    showErr('pinerr', '');
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    try { await store.claimAdmin(pin); S.dbError = ''; becomeAdmin(); }
    catch (e) { showErr('pinerr', denied(e) ? 'Неверный PIN.' : explain(e)); }
    finally { btn.disabled = false; }
  }
  function loginHtml() {
    return `<div class="center-screen login-screen">
      <form class="card login enter" data-form="pin" novalidate>
        ${logo('login-logo')}
        <h1>Вход для ведущего</h1>
        <p class="muted">${DEMO ? 'Демо-режим: подойдёт любой PIN.' : 'PIN задаётся в правилах базы Firebase — см. README.'}</p>
        <label class="field"><span>PIN ведущего</span><input name="pin" type="password" autocomplete="current-password" required></label>
        <p class="err" data-p="pinerr" role="alert"></p>
        <button class="btn btn-primary btn-lg" type="submit">${I.key}<span>Войти</span></button>
        <a class="btn-link" href="./">Я игрок</a>
      </form>
    </div>`;
  }
  function adminFrame(main) {
    return `<div class="ad">
      <header class="ad-top">
        ${logo('ad-logo')}
        <div class="ad-title"><b>${T(QUIZ.title)}</b><span>ведущий</span></div>
        <nav class="ad-nav" aria-label="Управление">
          <span class="nav-slot" data-p="rulesbtn"></span>
          <a class="btn btn-ghost" href="#screen" target="_blank" rel="noopener">${I.monitor}<span>Экран</span></a>
          <button class="btn btn-ghost" type="button" data-act="copy">${I.link}<span>Ссылка для игроков</span></button>
          <details class="menu"><summary class="btn btn-ghost" aria-label="Ещё">${I.more}</summary><div class="menu-pop" data-p="menu"></div></details>
        </nav>
      </header>
      <div class="ad-body">
        <main class="ad-main">${main}</main>
        <aside class="ad-side">
          <section class="card side-card">
            <div class="card-head"><h2>Рейтинг</h2><span class="muted" data-p="pcount"></span></div>
            <ol class="tlist" data-p="tlist"></ol>
            <p class="muted small side-hint">Кнопки + и − меняют баллы на 100, например за ответ голосом. Крестик убирает игрока из рейтинга.</p>
          </section>
          <section class="card join-card">
            <div class="qr" data-p="qr"></div>
            <div class="join-text"><span class="muted small">Ссылка для игроков</span><a data-p="joinurl" target="_blank" rel="noopener"></a></div>
          </section>
        </aside>
      </div>
    </div>`;
  }
  function boardHtml(admin) {
    const played = S.state.played || {};
    const cur = current();
    let h = `<div class="board" style="--cols:${QUIZ.categories.length}">`;
    QUIZ.categories.forEach((cat, ci) => { h += `<div class="b-head t-${cat.color || COLORS[ci % 6]}" title="${esc(cat.name)}"><span class="b-full">${esc(cat.name)}</span><span class="b-short">${esc(cat.short || cat.name)}</span></div>`; });
    for (let qi = 0; qi < ROWS; qi++) {
      QUIZ.categories.forEach((cat, ci) => {
        const q = QS[`c${ci}-${(qi + 1) * 100}`];
        if (!q) { h += '<div class="b-empty"></div>'; return; }
        const cls = `b-cell t-${q.color}${played[q.id] ? ' played' : ''}${cur && cur.id === q.id ? ' current' : ''}`;
        const label = `${q.cat}, ${q.value}${played[q.id] ? ', сыгран' : ''}`;
        if (admin) {
          const mark = q.special ? `<span class="b-mark" title="${SPECIAL[q.special]}">${q.special === 'cat' ? I.cat : I.gavel}</span>` : '';
          h += `<button type="button" class="${cls}" data-act="open" data-id="${q.id}" aria-label="${esc(label)}">${q.value}${mark}</button>`;
        } else {
          h += `<div class="${cls}" aria-label="${esc(label)}">${q.value}</div>`;
        }
      });
    }
    return h + '</div>';
  }
  function adminBoardHtml() {
    return `<section class="ad-board enter">
      <div data-p="endnote"></div>
      <div class="sec-head"><h1>Табло</h1><span class="muted" data-p="playedcount"></span></div>
      <div data-p="board"></div>
      <div class="ad-board-foot">
        <p class="muted small">Нажмите на клетку — кейс откроется у всех игроков. <span class="legend">${I.cat} кот в мешке</span> <span class="legend">${I.gavel} аукцион</span></p>
        <button class="btn btn-primary" type="button" data-act="final">${I.flag}<span>Финал</span></button>
      </div>
    </section>`;
  }
  function adminQuestionHtml(q, cur) {
    const mode = curMode(cur);
    return `<section class="qp enter">
      <div class="qp-bar">
        <button class="btn btn-ghost" type="button" data-act="back">${I.back}<span>К табло</span></button>
        <span class="pill" data-p="openpill"></span>
      </div>
      <div class="qp-grid">
        <div class="qp-case">
          ${caseHtml(q, 'card')}
          ${q.note ? `<div class="card note">${I.key}<div><b>Подсказка ведущему</b><p>${T(q.note)}</p></div></div>` : ''}
        </div>
        <div class="qp-ctrl">
          ${isTargeted(mode) ? specialCtrlHtml(mode, q) : ''}
          ${mode === 'final' ? `<div class="card special t-navy"><h3>${I.flag}Финал</h3><p>Игроки сами пишут ставку — она видна рядом с ответом. Зачёт добавит ставку, незачёт отнимет.</p></div>` : ''}
          <div class="card special t-lime"><h3>${I.check}Как ставить баллы</h3><p>${mode === 'final' || mode === 'auction'
            ? 'Зачёт — плюс ставка, незачёт — минус ставка. В поле «±» можно вписать любое число.'
            : `Сильный ответ — ${q.value}, частично верный — меньше: впишите число в поле «±».`}</p></div>
          <div class="qp-actions" data-p="openbtn"></div>
        </div>
      </div>
      <section class="card answers">
        <div class="card-head"><h2>Ответы</h2><span class="muted" data-p="anscount"></span></div>
        <div class="ans-list" data-list="answers"></div>
        <div class="ans-wait" data-p="notyet"></div>
      </section>
    </section>`;
  }
  function specialCtrlHtml(mode, q) {
    const cat = mode === 'cat';
    return `<div class="card special t-${cat ? 'lightblue' : 'purple'}">
      <h3>${cat ? I.cat : I.gavel}${SPECIAL[mode]}</h3>
      <p>${cat ? `Кому отдать вопрос? Отвечает только этот игрок, за ${q.value}.` : 'Игроки делают ставки в телефонах. Отдайте вопрос тому, кто поставил больше.'}</p>
      ${cat ? '' : '<div class="bids" data-p="bids"></div>'}
      ${cat ? '' : '<p class="small muted">Или выберите игрока вручную:</p>'}
      <div class="special-form">
        <label class="field"><span>Игрок</span><select name="target"></select></label>
        ${cat ? '' : `<label class="field field-bet"><span>Ставка</span><input name="bet" type="number" inputmode="numeric" min="0" step="50" value="${q.value}"></label>`}
        <button class="btn btn-primary" type="button" data-act="target">${cat ? 'Отдать вопрос' : 'Отвечает он'}</button>
      </div>
      <p class="small" data-p="targetinfo"></p>
    </div>`;
  }
  function renderAdmin() {
    if (!S.adminChecked || !S.loaded.state || !S.loaded.players) { mount('a:wait', loadingHtml()); return; }
    if (!S.isAdmin) { mount('a:login', loginHtml(), () => { const i = root.querySelector('input[name="pin"]'); if (i) i.focus(); }); return; }
    const cur = current();
    const fresh = mount('a:' + (cur ? 'q:' + cur.id + ':' + (cur.startedAt || '') : 'board'), adminFrame(cur ? adminQuestionHtml(QS[cur.id], cur) : adminBoardHtml()));
    if (fresh) put('qr', qrSvg(joinUrl()));
    patchAdmin(cur);
  }
  function playerRowsHtml() {
    const list = ranking();
    if (!list.length) return '<li class="lb-empty">Игроков пока нет. Покажите на экране QR-код.</li>';
    return list.map((r) => `<li class="trow">
        <div class="trow-main">
          <span class="lb-place">${r.place}</span>
          <span class="lb-name">${pdot(r.uid)}<span><b>${esc(r.name)}</b></span></span>
          <span class="lb-score">${num(r.score)}</span>
          <span class="ptools">
            <button class="g g-icon" type="button" data-act="adj" data-uid="${esc(r.uid)}" data-v="-100" title="Минус 100" aria-label="Минус 100: ${esc(r.name)}">${I.minus}</button>
            <button class="g g-icon" type="button" data-act="adj" data-uid="${esc(r.uid)}" data-v="100" title="Плюс 100" aria-label="Плюс 100: ${esc(r.name)}">${I.plus}</button>
            <button class="g g-icon g-del" type="button" data-act="kick" data-uid="${esc(r.uid)}" title="Убрать из игры" aria-label="Убрать из игры: ${esc(r.name)}">${I.x}</button>
          </span>
        </div>
      </li>`).join('');
  }
  function patchAdmin(cur) {
    const st = S.state;
    put('pcount', people(playerIds().length));
    put('tlist', playerRowsHtml());
    put('joinurl', esc(shortUrl()));
    root.querySelectorAll('[data-p="joinurl"]').forEach((a) => { a.href = joinUrl(); });
    put('rulesbtn', `<button class="btn ${st.rules ? 'btn-lime' : 'btn-ghost'}" type="button" data-act="showrules" aria-pressed="${st.rules ? 'true' : 'false'}" title="Показать правила игры на экране для проектора">${I.book}<span>${st.rules ? 'Убрать правила' : 'Правила на экран'}</span></button>`);
    put('menu', `${st.ended
      ? `<button type="button" data-act="resume">${I.play}<span>Продолжить игру</span></button>`
      : `<button type="button" data-act="end">${I.trophy}<span>Завершить игру и показать рейтинг</span></button>`}
      <button type="button" data-act="export">${I.download}<span>Скачать ответы (CSV)</span></button>
      <button type="button" class="danger" data-act="reset">${I.reset}<span>Новая игра…</span></button>`);
    if (!cur) {
      const playedN = Object.keys(st.played || {}).filter((id) => id !== 'final' && QS[id]).length;
      put('playedcount', `Сыграно ${playedN} из ${CASES_TOTAL}`);
      put('board', boardHtml(true));
      put('endnote', st.ended ? `<div class="callout callout-special">${I.trophy}<div><b>Игра завершена</b> — игроки и экран показывают итоговый рейтинг.</div><button class="btn btn-small" type="button" data-act="resume">Продолжить</button></div>` : '');
      return;
    }
    const q = QS[cur.id];
    const mode = curMode(cur);
    const waitingTarget = isTargeted(mode) && !cur.target;
    put('openpill', cur.open ? `<span class="pill-open">${I.unlock}Приём ответов открыт</span>` : `<span class="pill-closed">${I.lock}${waitingTarget ? (mode === 'auction' ? 'Идут торги' : 'Выберите игрока') : 'Приём закрыт'}</span>`);
    put('openbtn', (waitingTarget ? '' : (cur.open
      ? `<button class="btn btn-ghost" type="button" data-act="close">${I.lock}<span>Закрыть приём ответов</span></button>`
      : `<button class="btn btn-ghost" type="button" data-act="reopen">${I.unlock}<span>Открыть приём снова</span></button>`))
      + `<button class="btn btn-lime" type="button" data-act="back">${I.check}<span>Готово — к табло</span></button>`);
    if (isTargeted(mode)) {
      const sel = root.querySelector('select[name="target"]');
      if (sel) {
        const t = totals();
        const ids = playerIds();
        const sig = ids.map((uid) => uid + ':' + playerName(uid) + ':' + (t[uid] || 0)).join('|') + '#' + (cur.target || '');
        if (sel.__sig !== sig) {
          const keep = sel.__sig ? sel.value : (cur.target || '');
          sel.__sig = sig;
          sel.innerHTML = '<option value="">— выберите —</option>' + ids
            .map((uid) => `<option value="${esc(uid)}">${esc(playerName(uid))} · ${num(t[uid] || 0)}</option>`).join('');
          sel.value = keep || cur.target || '';
        }
      }
      if (mode === 'auction') {
        const bids = bidsOf(cur.id);
        put('bids', bids.length
          ? `<ol class="bid-list">${bids.map((b, i) => `<li class="${i === 0 ? 'top' : ''}${cur.target === b.uid ? ' chosen' : ''}">${pdot(b.uid)}<span class="bid-name">${esc(playerName(b.uid))}</span><b class="bid-v">${b.v}</b>
              <button class="g" type="button" data-act="give" data-uid="${esc(b.uid)}" data-v="${b.v}">${cur.target === b.uid ? 'Отвечает' : 'Отдать'}</button></li>`).join('')}</ol>`
          : '<p class="muted small">Ставок пока нет.</p>');
      }
      put('targetinfo', cur.target ? `Отвечает <b>${esc(playerName(cur.target))}</b>${mode === 'auction' ? `, ставка ${esc(cur.bet)}` : ''}. Можно поменять.` : '');
    }
    patchAnswers(q, cur, mode);
  }
  function gradeValues(q, cur, mode, a) {
    if (mode === 'auction') { const b = Number(cur.bet) || q.value; return [b, -b]; }
    if (mode === 'final') { const b = Number(a && a.bet) || 0; return [b, -b]; }
    return [q.value, 0];
  }
  function patchAnswers(q, cur, mode) {
    const box = root.querySelector('[data-list="answers"]');
    if (!box) return;
    const ans = (S.answers && S.answers[q.id]) || {};
    const grades = (S.grades && S.grades[q.id]) || {};
    const nameOf = (uid, a) => (S.players[uid] && S.players[uid].name) || (a && a.name) || 'Игрок';
    const entries = Object.entries(ans).filter(([, a]) => a && typeof a === 'object')
      .map(([uid, a]) => ({ uid, a, name: nameOf(uid, a) }))
      .sort((x, y) => x.name.localeCompare(y.name, 'ru') || x.uid.localeCompare(y.uid));
    const seen = new Set();
    entries.forEach(({ uid, a, name }, idx) => {
      seen.add(uid);
      let row = Array.from(box.children).find((el) => el.dataset.uid === uid);
      if (!row) {
        row = document.createElement('div');
        row.className = 'ans';
        row.dataset.uid = uid;
        row.innerHTML = `<div class="ans-main">
            <div class="ans-meta" data-x="meta"></div>
            <p class="ans-text" data-x="text"></p>
          </div>
          <div class="ans-grade">
            <div class="ans-btns" data-x="btns"></div>
            <form class="ans-custom" data-form="custom" data-uid="${esc(uid)}" novalidate>
              <input name="v" type="number" inputmode="numeric" step="50" placeholder="±" aria-label="Свои баллы">
              <button class="g" type="submit">OK</button>
            </form>
            <div class="ans-cur" data-x="cur"></div>
          </div>`;
      }
      if (box.children[idx] !== row) box.insertBefore(row, box.children[idx] || null);
      const g = grades[uid];
      const [plus, minus] = gradeValues(q, cur, mode, a);
      part(row, 'meta', `${pdot(uid)}<b>${esc(name)}</b><span class="muted">${clock(a.at)}</span>${mode === 'final' ? `<span class="chip">ставка ${esc(a.bet || 0)}</span>` : ''}`);
      part(row, 'text', esc(a.text));
      part(row, 'btns', `<button class="g g-yes${g != null && g === plus ? ' on' : ''}" type="button" data-act="grade" data-uid="${esc(uid)}" data-v="${plus}">${I.check}<span>${signed(plus)}</span></button>
        <button class="g g-no${g != null && g === minus && g !== plus ? ' on' : ''}" type="button" data-act="grade" data-uid="${esc(uid)}" data-v="${minus}">${I.x}<span>${minus ? signed(minus) : '0'}</span></button>`);
      part(row, 'cur', g == null ? '' : `<span class="ans-score ${g > 0 ? 'plus' : g < 0 ? 'minus' : 'zero'}">${signed(g)}</span>
        <button class="btn-link small" type="button" data-act="ungrade" data-uid="${esc(uid)}">сбросить</button>`);
      row.classList.toggle('graded', g != null);
    });
    Array.from(box.children).forEach((row) => { if (!seen.has(row.dataset.uid)) row.remove(); });
    const graded = entries.filter(({ uid }) => grades[uid] != null).length;
    const pool = isTargeted(mode) ? (cur.target ? [cur.target] : []) : playerIds();
    put('anscount', entries.length ? `${entries.length}${pool.length > 1 ? ' из ' + pool.length : ''} · оценено ${graded}` : '');
    const missing = pool.filter((uid) => !ans[uid]);
    put('notyet', missing.length
      ? `<p class="muted small">${cur.open ? 'Ещё пишут' : 'Не ответили'}: ${missing.map((uid) => `<span class="chip">${pdot(uid)}${esc(playerName(uid))}</span>`).join(' ')}</p>`
      : (entries.length ? '' : `<p class="muted">${isTargeted(mode) && !cur.target ? (mode === 'auction' ? 'Сначала отдайте вопрос победителю торгов.' : 'Сначала выберите игрока.') : 'Ответов пока нет.'}</p>`));
  }

  // все ответы игры одной таблицей: открывается в Excel и Google Таблицах
  function exportAnswers() {
    const ans = S.answers || {};
    const cell = (v) => {
      let t = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // чтобы Excel не принял ответ за формулу
      return '"' + t.replace(/"/g, '""') + '"';
    };
    const rows = [['Тема', 'Стоимость', 'Кейс', 'Игрок', 'Ответ', 'Ставка', 'Баллы', 'Время']];
    for (const id of Object.keys(QS)) {
      const q = QS[id];
      const list = Object.entries(ans[id] || {}).filter(([, a]) => a && typeof a === 'object')
        .map(([uid, a]) => ({ uid, a, name: (S.players[uid] && S.players[uid].name) || a.name || 'Игрок' }))
        .sort((x, y) => x.name.localeCompare(y.name, 'ru'));
      for (const { uid, a, name } of list) {
        const g = S.grades[id] && S.grades[id][uid];
        rows.push([q.cat, q.value || '', q.title, name, a.text, a.bet == null ? '' : a.bet, g == null ? '' : g,
          typeof a.at === 'number' ? new Date(a.at).toLocaleString('ru-RU') : '']);
      }
    }
    const count = rows.length - 1;
    if (!count) { toast('Ответов пока нет'); return; }
    const t = totals();
    rows.push([], ['Итоговый рейтинг'], ['Место', 'Игрок', 'Баллы']);
    ranking().forEach((r) => rows.push([r.place, r.name, t[r.uid] || 0]));
    const csv = '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    const d = new Date();
    link.href = url;
    const two = (n) => String(n).padStart(2, '0');
    link.download = `svoya-igra-otvety-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.csv`;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => { link.remove(); URL.revokeObjectURL(url); }, 3000);
    toast(`Скачано ответов: ${count}`);
  }

  async function openQuestion(id) {
    if ((S.state.played || {})[id] && !window.confirm('Этот кейс уже сыгран. Открыть его снова?')) return;
    const mode = modeOf(id);
    const upd = { 'state/current': { id, mode, open: !isTargeted(mode), startedAt: store.TS }, 'state/rules': null };
    if (mode === 'auction') upd[`bids/${id}`] = null; // торги каждый раз начинаются заново
    await store.update(upd);
  }
  async function backToBoard() {
    const cur = current();
    if (!cur) return;
    const answered = Object.keys((S.answers && S.answers[cur.id]) || {}).length;
    const graded = Object.keys((S.grades && S.grades[cur.id]) || {}).length;
    const long = typeof cur.startedAt === 'number' && Date.now() - cur.startedAt > 15000;
    const upd = { 'state/current': null, 'state/last': cur.id };
    if (answered || graded || long || cur.target) upd[`state/played/${cur.id}`] = true;
    await store.update(upd);
  }
  async function giveTo(uid, bet) {
    const cur = current();
    if (!cur || !uid) return;
    const upd = { 'state/current/target': uid, 'state/current/open': true };
    if (curMode(cur) === 'auction') {
      if (!(bet > 0)) { toast('Укажите ставку'); return; }
      upd['state/current/bet'] = bet;
    }
    await store.update(upd);
  }
  async function setTarget() {
    const sel = root.querySelector('select[name="target"]');
    const uid = sel && sel.value;
    if (!uid) { toast('Выберите игрока'); return; }
    const betEl = root.querySelector('.special-form input[name="bet"]');
    await giveTo(uid, betEl ? Math.round(Number(betEl.value)) : 0);
  }
  async function grade(uid, v) {
    const cur = current();
    if (!cur) return;
    const path = `grades/${cur.id}/${uid}`;
    const now = S.grades[cur.id] && S.grades[cur.id][uid];
    if (now === v) await store.remove(path); else await store.set(path, v);
  }

  // ================= ЭКРАН =================
  // правила на экране: ведущий включает их для всех экранов, кнопка в углу экрана переключает только этот экран
  let screenRules = null, rulesSeen;
  function screenShowsRules() {
    const g = !!S.state.rules;
    if (g !== rulesSeen) { rulesSeen = g; screenRules = null; }
    return screenRules !== null ? screenRules : g;
  }
  const scRulesBtn = (on) => `<button class="sc-rules-btn" type="button" data-act="screenrules">${on ? I.x : I.book}<span>${on ? 'Закрыть правила' : 'Правила'}</span></button>`;
  function rulesScreenHtml() {
    return `<div class="sc sc-rules">
        <header class="sc-rules-head enter">${logo('sc-logo')}<h1>Правила игры</h1></header>
        <ol class="sc-rules-grid">${QUIZ.rules.map((r, i) => `<li class="t-${COLORS[i % 6]}" style="animation-delay:${0.05 + i * 0.06}s">
            <span class="rule-num">${blob()}<b>${i + 1}</b></span>
            <div><h2>${esc(r.title)}</h2><p>${T(r.text)}</p></div></li>`).join('')}</ol>
        <div class="sc-rules-join enter"><div class="qr" data-p="qr"></div><span>Подключайтесь с телефона: <b data-p="url"></b></span></div>
        ${scRulesBtn(true)}
      </div>`;
  }
  function renderScreen() {
    if (!S.loaded.state || !S.loaded.players) { mount('s:wait', loadingHtml()); return; }
    const st = S.state;
    const cur = current();
    if (screenShowsRules()) {
      if (mount('s:rules', rulesScreenHtml())) put('qr', qrSvg(joinUrl()));
      put('url', esc(shortUrl()));
      return;
    }
    if (st.ended) {
      mount('s:ended', `<div class="sc sc-end">
          ${logo('sc-logo')}
          <h1 class="enter">Итоговый рейтинг</h1>
          <div class="podium" data-p="podium"></div>
          <ol class="lb lb-screen" data-p="lb"></ol>
          ${scRulesBtn(false)}
        </div>`);
    } else if (!cur) {
      if (mount('s:lobby', `<div class="sc sc-lobby">
          <section class="sc-intro enter">
            ${logo('sc-logo')}
            <h1>${esc(QUIZ.title).replace(/ (\S+)$/, '<br>$1')}</h1>
            <p class="sub">${T(QUIZ.subtitle)}</p>
            <div class="card sc-join"><div class="qr" data-p="qr"></div>
              <div><span class="kicker">Подключайтесь</span><b class="sc-url" data-p="url"></b><span class="muted" data-p="pcount"></span></div></div>
            <ol class="lb lb-screen" data-p="lb"></ol>
          </section>
          <section class="sc-board enter" style="animation-delay:.08s"><div data-p="board"></div></section>
          ${scRulesBtn(false)}
        </div>`)) put('qr', qrSvg(joinUrl()));
    } else {
      const q = QS[cur.id];
      mount('s:q:' + cur.id, `<div class="sc sc-q t-${q.color}">
          <section class="sc-case enter">
            ${tag(q)}
            <h1 class="case-title">${T(q.title)}</h1>
            <p class="case-text">${T(q.text)}</p>
            <p class="case-q">${T(q.question)}</p>
            <div class="sc-status" data-p="status"></div>
          </section>
          <section class="sc-art">${art(q, q.value ? String(q.value) : 'Финал')}</section>
          ${scRulesBtn(false)}
        </div>`);
    }
    patchScreen(cur);
  }
  function patchScreen(cur) {
    const list = ranking();
    put('pcount', `${people(list.length)} в игре`);
    put('url', esc(shortUrl()));
    put('board', boardHtml(false));
    if (S.state.ended) {
      put('lb', list.length > 3 ? lbRows(list.slice(3), null, 7) : '');
      const order = [1, 0, 2];
      put('podium', order.map((i) => {
        const r = list[i];
        if (!r) return '<div class="pod pod-empty"></div>';
        return `<div class="pod pod-${i + 1} t-${r.color}">
          <div class="pod-name">${esc(r.name)}</div><div class="pod-score">${num(r.score)} ${bally(r.score)}</div>
          <div class="pod-step">${blob()}<b>${r.place}</b></div></div>`;
      }).join(''));
      return;
    }
    if (!cur) { put('lb', lbRows(list, null, 8)); return; }
    const mode = curMode(cur);
    const answered = new Set(Object.keys((S.answered && S.answered[cur.id]) || {}));
    let html;
    if (isTargeted(mode)) {
      const ico = mode === 'cat' ? I.cat : I.gavel;
      if (!cur.target && mode === 'cat') {
        html = `<div class="sc-banner">${ico}<span><b>Кот в мешке!</b> Ведущий выбирает, кому достанется вопрос.</span></div>`;
      } else if (!cur.target) {
        const top = bidsOf(cur.id)[0];
        html = `<div class="sc-banner">${ico}<span><b>Аукцион!</b> Ставки — в телефонах. ${top
          ? `Больше всех: <b>${esc(playerName(top.uid))}</b> — ${top.v}`
          : `Начальная ставка — ${QS[cur.id].value}.`}</span></div>`;
      } else {
        html = `<div class="sc-banner">${ico}<span>Отвечает <b>${esc(playerName(cur.target))}</b>${mode === 'auction' && cur.bet ? `, ставка ${esc(cur.bet)}` : ''}${answered.has(cur.target) ? ' · ответ получен' : ''}</span></div>`;
      }
    } else {
      const ids = playerIds();
      const done = ids.filter((uid) => answered.has(uid)).length;
      html = `<div class="sc-count"><b>${done}</b> из ${ids.length} ${plural(ids.length, 'ответил', 'ответили', 'ответили')}</div>
        <div class="sc-teams${ids.length > 12 ? ' many' : ''}">${ids.map((uid) => `<span class="sc-team t-${pcolor(uid)}${answered.has(uid) ? ' done' : ''}">${blob()}<span>${esc(playerName(uid))}</span>${answered.has(uid) ? I.check : ''}</span>`).join('')}</div>`;
    }
    if (!cur.open && !(isTargeted(mode) && !cur.target)) html = `<div class="sc-closed">${I.lock}Приём ответов закрыт</div>` + html;
    put('status', html);
  }

  // ---------- события ----------
  const ACTIONS = {
    rules: () => openRules(),
    showrules: () => store.set('state/rules', S.state.rules ? null : true).catch(fail),
    screenrules: () => { screenRules = !screenShowsRules(); changed(); },
    leave: () => {
      const p = S.players[S.uid];
      if (!p || !window.confirm('Изменить имя? Баллы сохранятся.')) return;
      S.prevName = p.name;
      store.remove(`players/${S.uid}`).catch(fail);
    },
    copy: () => {
      const url = joinUrl();
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject(new Error('no clipboard')))
        .then(() => toast('Ссылка скопирована'))
        .catch(() => window.prompt('Ссылка для игроков:', url));
    },
    open: (b) => openQuestion(b.dataset.id).catch(fail),
    final: () => openQuestion('final').catch(fail),
    back: () => backToBoard().catch(fail),
    close: () => store.set('state/current/open', false).catch(fail),
    reopen: () => store.set('state/current/open', true).catch(fail),
    target: () => setTarget().catch(fail),
    give: (b) => giveTo(b.dataset.uid, Number(b.dataset.v)).catch(fail),
    grade: (b) => grade(b.dataset.uid, Number(b.dataset.v)).catch(fail),
    ungrade: (b) => { const cur = current(); if (cur) store.remove(`grades/${cur.id}/${b.dataset.uid}`).catch(fail); },
    adj: (b) => {
      const now = Number(S.grades.adj && S.grades.adj[b.dataset.uid]) || 0;
      const v = now + Number(b.dataset.v);
      store.set(`grades/adj/${b.dataset.uid}`, v === 0 ? null : v).catch(fail);
    },
    kick: (b) => {
      if (!window.confirm(`Убрать «${playerName(b.dataset.uid)}» из игры? Если он зайдёт снова с того же телефона, баллы вернутся.`)) return;
      store.remove(`players/${b.dataset.uid}`).catch(fail);
    },
    end: () => { closeMenu(); store.update({ 'state/current': null, 'state/ended': true, 'state/rules': null }).catch(fail); },
    resume: () => { closeMenu(); store.set('state/ended', null).catch(fail); },
    export: () => { closeMenu(); exportAnswers(); },
    reset: () => {
      closeMenu();
      if (!window.confirm('Начать новую игру? Игроки, ответы, ставки и баллы удалятся безвозвратно. Если ответы нужны, сначала нажмите «Скачать ответы (CSV)».')) return;
      store.update({ players: null, answers: null, answered: null, grades: null, bids: null, state: null }).then(() => toast('Новая игра: игроки могут подключаться')).catch(fail);
    },
  };
  const FORMS = {
    reg: submitReg,
    answer: submitAnswer,
    bid: submitBid,
    pin: submitPin,
    custom: (f) => {
      const v = Math.round(Number(f.v.value));
      if (f.v.value === '' || !Number.isFinite(v)) { toast('Введите число баллов'); return; }
      const cur = current();
      if (!cur) return;
      store.set(`grades/${cur.id}/${f.dataset.uid}`, v).then(() => { f.v.value = ''; }).catch(fail);
    },
  };
  function closeMenu() { root.querySelectorAll('details.menu[open]').forEach((d) => d.removeAttribute('open')); }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !root.contains(b) || b.disabled) return;
    const fn = ACTIONS[b.dataset.act];
    if (fn) { e.preventDefault(); fn(b, e); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('details.menu')) closeMenu(); });
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const fn = FORMS[f.dataset.form];
    if (fn) Promise.resolve(fn(f)).catch(fail);
  });
  root.addEventListener('input', (e) => {
    const f = e.target.closest('form[data-form="answer"]');
    if (!f) return;
    f.dataset.dirty = '1';
    const cur = current();
    if (cur) writeDraft(cur, { text: f.text.value, bet: f.bet ? f.bet.value : undefined });
    patchStatus(f);
  });
  window.addEventListener('hashchange', () => location.reload());
  if (ROUTE === 'screen') document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && screenShowsRules()) { screenRules = false; changed(); } });

  // ---------- запуск ----------
  async function boot() {
    try {
      store = DEMO ? localStore() : await withTimeout(firebaseStore(CFG), 20000);
    } catch (e) {
      fatal(explain(e));
      return;
    }
    S.uid = store.uid;
    const onErr = (what) => (e) => { S.dbError = denied(e) ? `Нет доступа к данным (${what}). Проверьте, что правила из database.rules.json опубликованы.` : explain(e); changed(); };
    store.sub('state', (v) => {
      S.state = v || {};
      S.loaded.state = true;
      if (ROUTE === 'play') watchMine();
      changed();
    }, onErr('state'));
    store.sub('players', (v) => {
      S.players = v || {};
      S.loaded.players = true;
      if (ROUTE === 'play') watchMine();
      changed();
    }, onErr('players'));
    store.sub('grades', (v) => { S.grades = v || {}; changed(); }, onErr('grades'));
    store.sub('answered', (v) => { S.answered = v || {}; changed(); }, onErr('answered'));
    store.sub('bids', (v) => { S.bids = v || {}; changed(); }, onErr('bids'));
    let offTimer = 0;
    store.sub('.info/connected', (v) => {
      clearTimeout(offTimer);
      if (v) { if (!S.connected) { S.connected = true; changed(); } }
      else offTimer = setTimeout(() => { S.connected = false; changed(); }, 4000);
    });
    if (ROUTE === 'admin') adminInit(); else S.adminChecked = true;
    changed();
  }
  boot();
})();
