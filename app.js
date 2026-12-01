/* Своя игра волонтёра — онлайн-версия для команд.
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
    t = t.replace(/ — /g, ' — ').replace(/(\d) (?=[^\s—])/g, '$1 ').replace(/№ ?(\d)/g, '№ $1');
    let prev;
    do { prev = t; t = t.replace(/(^|[\s «(])([А-Яа-яЁё]{1,2}) /g, '$1$2 '); } while (t !== prev);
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
  const people = (n) => `${n} ${plural(n, 'участник', 'участника', 'участников')}`;
  const clock = (ts) => (typeof ts === 'number' ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');
  const joinUrl = () => location.href.split('#')[0].split('?')[0];
  const shortUrl = () => joinUrl().replace(/^https?:\/\//, '').replace(/index\.html$/, '').replace(/\/$/, '');
  const errText = (e) => String((e && (e.code || '')) + ' ' + ((e && e.message) || e || ''));
  const denied = (e) => /PERMISSION_DENIED|permission/i.test(errText(e));

  // ---------- вопросы и команды ----------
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

  const TEAM_COLORS = ['lime', 'lightblue', 'green', 'purple', 'mauve', 'navy'];
  const TEAM_DEFS = (QUIZ.teams || [1, 2, 3, 4, 5].map((n) => 'Команда ' + n)).map((t, i) => {
    const o = typeof t === 'string' ? { name: t } : t;
    return { tid: 't' + (i + 1), name: o.name, color: o.color || TEAM_COLORS[i % TEAM_COLORS.length] };
  });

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
    uid: null, state: {}, teams: {}, players: {}, grades: {}, answered: {}, answers: {}, mine: null,
    loaded: {}, connected: true, isAdmin: false, adminChecked: false, dbError: '', openTeams: new Set(),
  };
  let store = null;
  let timer = 0;
  const changed = () => { if (!timer) timer = setTimeout(() => { timer = 0; render(); }, 0); };

  const teams = () => TEAM_DEFS.map((t) => ({ ...t, name: (S.teams[t.tid] && S.teams[t.tid].name) || t.name }));
  const teamOf = (tid) => teams().find((t) => t.tid === tid) || { tid, name: 'Команда', color: 'navy' };
  const teamName = (tid) => teamOf(tid).name;
  const playerName = (uid) => (S.players[uid] && S.players[uid].name) || 'Игрок';
  const membersOf = (tid) => Object.entries(S.players).filter(([, p]) => p && p.team === tid)
    .map(([uid, p]) => ({ uid, name: p.name || 'Игрок' })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const myTeam = () => (S.players[S.uid] && S.players[S.uid].team) || null;
  function totals() {
    const t = {};
    for (const d of TEAM_DEFS) t[d.tid] = 0;
    for (const q of Object.keys(S.grades)) {
      const g = S.grades[q];
      if (g && typeof g === 'object') for (const tid of Object.keys(g)) if (tid in t) t[tid] += Number(g[tid]) || 0;
    }
    return t;
  }
  function ranking(all) { // команды по убыванию баллов; пустые команды без баллов не показываем
    const t = totals();
    const list = teams().map((d) => ({ ...d, score: t[d.tid] || 0, members: membersOf(d.tid).length }))
      .filter((r) => all || r.members > 0 || r.score !== 0);
    list.sort((a, b) => b.score - a.score || a.tid.localeCompare(b.tid));
    let place = 0, prev = null;
    list.forEach((r, i) => { if (r.score !== prev) { place = i + 1; prev = r.score; } r.place = place; });
    return list;
  }
  const activeTeams = () => teams().filter((t) => membersOf(t.tid).length > 0);
  const current = () => (S.state.current && QS[S.state.current.id] ? S.state.current : null);
  const curMode = (cur) => (cur && (cur.mode || modeOf(cur.id))) || 'normal';

  // ---------- общие куски разметки ----------
  const blob = (cls = '') => `<svg class="blob ${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="${BLOB}"/></svg>`;
  const tdot = (tid) => `<span class="tdot t-${teamOf(tid).color}">${blob()}</span>`;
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
  function lbRows(list, mine) {
    if (!list.length) return '<li class="lb-empty">Команды пока пустые</li>';
    return list.map((r) => `<li class="lb-row${r.tid === mine ? ' is-me' : ''}${r.place === 1 && r.score > 0 ? ' top' : ''}">
        <span class="lb-place">${r.place}</span>
        <span class="lb-name">${tdot(r.tid)}<span><b>${esc(r.name)}</b><small>${people(r.members)}</small></span></span>
        <span class="lb-score">${num(r.score)}</span></li>`).join('');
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
  function watchMine() { // ответ своей команды на текущий кейс
    const cur = current();
    const tid = myTeam();
    const key = cur && tid ? cur.id + '/' + tid : null;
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
        <fieldset class="team-pick"><legend>Ваша команда</legend>
          ${teams().map((t) => `<label class="team-opt t-${t.color}">
            <input type="radio" name="team" value="${t.tid}">
            <span class="team-box">${blob('team-blob')}<b data-p="tname-${t.tid}">${esc(t.name)}</b><small data-p="tcount-${t.tid}"></small></span>
          </label>`).join('')}
        </fieldset>
        <p class="err" data-p="regerr" role="alert"></p>
        <button class="btn btn-primary btn-lg" type="submit">Войти в игру</button>
        <p class="hint">Имя увидят ведущий и другие игроки.</p>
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
        <button class="btn-link" type="button" data-act="leave">${I.team}<span>Сменить команду</span></button>
      </footer>
    </div>`;
  }
  function lobbyHtml() {
    return `<section class="card wait enter">
        <div class="wait-art">${art({ color: teamOf(myTeam()).color, rot: 0, obj: 'bust' })}</div>
        <div class="wait-text"><h1>Ждём следующий кейс</h1><p>Как только ведущий откроет вопрос, он появится здесь.</p></div>
        <div class="wait-extra" data-p="last"></div>
        <div class="wait-extra" data-p="crew"></div>
      </section>
      <section class="card lb-card enter" style="animation-delay:.06s">
        <div class="card-head"><h2>Рейтинг команд</h2></div>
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
    if (isTargeted(mode)) {
      const ico = mode === 'cat' ? I.cat : I.gavel;
      if (!cur.target) {
        top = `<div class="callout callout-special enter">${ico}<div><b>${SPECIAL[mode]}!</b> ${mode === 'cat'
          ? 'Ведущий выбирает, какой команде отдать вопрос.' : 'Торгуйтесь голосом: отвечает команда, которая поставит больше.'}</div></div>`;
      } else if (mine) {
        top = `<div class="callout callout-you enter">${ico}<div>${mode === 'cat'
          ? `<b>Кот в мешке достался вашей команде!</b> Отвечаете только вы, за ${q.value}.`
          : `<b>Ваша команда выиграла аукцион.</b> Ставка — ${esc(cur.bet || q.value)}.`}</div></div>`;
      } else {
        top = `<div class="callout enter">${ico}<div>${SPECIAL[mode]}: отвечает команда <b data-p="targetname"></b>${mode === 'auction' && cur.bet ? `, ставка ${esc(cur.bet)}` : ''}.</div></div>`;
      }
    }
    if (mode === 'final') top = `<div class="callout callout-special enter">${I.flag}<div><b>Финал.</b> Поставьте часть баллов команды и напишите ответ: зачёт — плюс ставка, нет — минус.</div></div>`;
    let bottom = '';
    if (cur.open && mine) bottom = answerFormHtml(mode);
    else if (mine && !(isTargeted(mode) && !cur.target)) {
      bottom = `<section class="card closed enter"><div class="closed-head">${I.lock}<span>Приём ответов закрыт</span></div><div data-p="myanswer"></div><div data-p="result"></div></section>`;
    }
    return top + caseHtml(q, 'card enter') + bottom;
  }
  function answerFormHtml(mode) {
    const bet = mode === 'final' ? `<label class="field field-bet"><span>Ставка команды</span>
      <input name="bet" type="number" inputmode="numeric" min="0" step="50" placeholder="0"><small class="muted" data-p="betmax"></small></label>` : '';
    return `<form class="card answer enter" data-form="answer" novalidate style="animation-delay:.06s">
      <label class="field"><span>Ответ команды</span>
        <textarea name="text" rows="6" maxlength="3000" placeholder="Обсудите и напишите, как поступите на площадке"></textarea></label>
      ${bet}
      <p class="err" data-p="anserr" role="alert"></p>
      <div class="answer-row"><span class="status" data-p="status"></span>
        <button class="btn btn-primary" type="submit" data-p="sendlabel"></button></div>
      <p class="hint">Отправить может любой из команды — новый вариант заменит прежний.</p>
    </form>`;
  }

  function renderPlay() {
    if (!S.loaded.players || !S.loaded.state) { mount('loading', loadingHtml()); return; }
    const p = S.players[S.uid];
    if (!p || !TEAM_DEFS.some((t) => t.tid === p.team)) {
      mount('reg', regHtml(), () => { const i = root.querySelector('input[name="name"]'); if (i && p && p.name) i.value = p.name; });
      patchReg();
      return;
    }
    const st = S.state;
    const cur = current();
    let key, inner;
    if (st.ended) { key = 'ended'; inner = endedHtml(); }
    else if (!cur) { key = 'lobby'; inner = lobbyHtml(); }
    else {
      const q = QS[cur.id], mode = curMode(cur);
      const mine = !isTargeted(mode) || cur.target === p.team;
      key = ['q', cur.id, mode, cur.open ? 'open' : 'closed', cur.target || '-', mine ? 'mine' : 'watch', cur.bet || 0, cur.startedAt || 0].join(':');
      inner = playQuestionHtml(q, cur, mode, mine);
    }
    if (mount(`play:${p.team}:${key}`, playFrame(inner))) fillAnswerForm();
    patchPlay();
  }
  function patchReg() {
    for (const t of teams()) {
      put('tname-' + t.tid, esc(t.name));
      put('tcount-' + t.tid, people(membersOf(t.tid).length));
    }
  }
  function fillAnswerForm() {
    const f = root.querySelector('form[data-form="answer"]');
    const cur = current();
    if (!f || !cur) return;
    const d = readDraft(cur);
    if (d && d.text) { f.text.value = d.text; if (f.bet && d.bet != null) f.bet.value = d.bet; f.dataset.dirty = '1'; }
    else syncFromTeam(f);
  }
  function syncFromTeam(f) { // подтянуть ответ, который отправил кто-то из команды, если вы сами ничего не правили
    if (f.dataset.dirty === '1' || !S.mine || document.activeElement === f.text) return;
    if (f.text.value !== (S.mine.text || '')) f.text.value = S.mine.text || '';
    if (f.bet && S.mine.bet != null && String(f.bet.value) !== String(S.mine.bet)) f.bet.value = S.mine.bet;
  }
  function patchPlay() {
    const p = S.players[S.uid];
    if (!p) return;
    const tid = p.team;
    const list = ranking(false);
    const row = list.find((r) => r.tid === tid);
    const score = totals()[tid] || 0;
    put('me', `${tdot(tid)}<span class="me-text"><b>${esc(teamName(tid))}</b><small>${esc(p.name)}</small></span><span class="me-score">${num(score)}</span>`);
    put('lb', lbRows(list, tid));
    put('myplace', row ? `Ваша команда «${esc(row.name)}» — ${row.place} место из ${list.length}. ${num(score)} ${bally(score)}.` : '');
    put('last', lastHtml(tid));
    const crew = membersOf(tid);
    put('crew', `<p class="label">В команде ${people(crew.length)}</p><div class="chips">${crew.map((m) => `<span class="chip${m.uid === S.uid ? ' chip-me' : ''}">${esc(m.name)}</span>`).join('')}</div>`);
    const cur = current();
    if (!cur) return;
    put('targetname', `«${esc(teamName(cur.target))}»`);
    put('myanswer', S.mine
      ? `<p class="label">Ответ команды${S.mine.bet != null ? ` · ставка ${esc(S.mine.bet)}` : ''}${S.mine.byName ? ` · отправил(а) ${esc(S.mine.byName)}` : ''}</p><p class="my-text">${esc(S.mine.text)}</p>`
      : '<p class="muted">Команда не успела ответить.</p>');
    const g = S.grades[cur.id] && S.grades[cur.id][tid];
    put('result', g != null
      ? `<div class="result ${g > 0 ? 'plus' : g < 0 ? 'minus' : 'zero'}"><span>${g > 0 ? 'Ведущий поставил команде' : g < 0 ? 'Ставка сгорела' : 'Ответ не засчитан'}</span><b>${signed(g)}</b></div>`
      : (S.mine ? '<p class="muted">Ведущий проверяет ответы…</p>' : ''));
    const f = root.querySelector('form[data-form="answer"]');
    if (f) {
      syncFromTeam(f);
      put('betmax', `Можно от 0 до ${Math.max(0, score)}`);
      patchStatus(f);
    }
  }
  function patchStatus(f) {
    const sent = S.mine;
    const same = sent && f.text.value.trim() === (sent.text || '').trim() && (!f.bet || Number(f.bet.value || 0) === Number(sent.bet || 0));
    if (same) f.dataset.dirty = '';
    put('sendlabel', `${I.send}<span>${sent ? 'Заменить ответ' : 'Отправить'}</span>`);
    let html = '';
    if (sent && same) html = `<span class="ok">${I.done}Ответ команды отправлен${sent.byName ? ' · ' + esc(sent.byName) : ''}${clock(sent.at) ? ', ' + clock(sent.at) : ''}</span>`;
    else if (sent) html = `<span class="warn">У команды уже есть ответ${sent.byName ? ' от ' + esc(sent.byName) : ''} — ваш вариант его заменит</span>`;
    put('status', html);
  }
  function lastHtml(tid) {
    const id = S.state.last;
    const q = id && QS[id];
    if (!q) return '';
    const g = S.grades[id] && S.grades[id][tid];
    const answered = S.answered[id] && S.answered[id][tid];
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
    const team = (f.querySelector('input[name="team"]:checked') || {}).value;
    if (name.length < 2) return showErr('regerr', 'Введите имя — хотя бы две буквы.');
    if (!team) return showErr('regerr', 'Выберите свою команду.');
    const taken = Object.entries(S.players).some(([u, p]) => u !== S.uid && p && String(p.name).toLowerCase() === name.toLowerCase());
    if (taken) return showErr('regerr', 'Такое имя уже есть в игре. Добавьте фамилию или её первую букву.');
    showErr('regerr', '');
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    try { await store.set(`players/${S.uid}`, { name, team, joinedAt: store.TS }); }
    catch (e) { showErr('regerr', explain(e)); }
    finally { btn.disabled = false; }
  }
  async function submitAnswer(f) {
    const cur = current();
    const p = S.players[S.uid];
    if (!cur || !cur.open || !p) return showErr('anserr', 'Приём ответов уже закрыт.');
    const text = f.text.value.trim();
    if (!text) return showErr('anserr', 'Напишите ответ.');
    const ans = { text, by: S.uid, byName: p.name, at: store.TS };
    if (curMode(cur) === 'final') {
      const max = Math.max(0, totals()[p.team] || 0);
      const bet = Math.round(Number(f.bet.value || 0));
      if (!Number.isFinite(bet) || bet < 0) return showErr('anserr', 'Ставка — число от 0.');
      if (bet > max) return showErr('anserr', `Ставка не может быть больше баллов команды: максимум ${max}.`);
      ans.bet = bet;
    }
    showErr('anserr', '');
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    const unlock = setTimeout(() => { btn.disabled = false; }, 1500);
    try {
      await store.update({ [`answers/${cur.id}/${p.team}`]: ans, [`answered/${cur.id}/${p.team}`]: true });
      f.dataset.dirty = '';
      writeDraft(cur, null);
      toast('Ответ команды отправлен');
    } catch (e) {
      showErr('anserr', denied(e) ? 'Приём ответов уже закрыт — ответ не принят.' : explain(e));
    } finally { clearTimeout(unlock); btn.disabled = false; patchStatus(f); }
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
          <a class="btn btn-ghost" href="#screen" target="_blank" rel="noopener">${I.monitor}<span>Экран</span></a>
          <button class="btn btn-ghost" type="button" data-act="copy">${I.link}<span>Ссылка для игроков</span></button>
          <details class="menu"><summary class="btn btn-ghost" aria-label="Ещё">${I.more}</summary><div class="menu-pop" data-p="menu"></div></details>
        </nav>
      </header>
      <div class="ad-body">
        <main class="ad-main">${main}</main>
        <aside class="ad-side">
          <section class="card side-card">
            <div class="card-head"><h2>Рейтинг команд</h2><span class="muted" data-p="pcount"></span></div>
            <ol class="tlist" data-p="tlist"></ol>
            <p class="muted small side-hint">Кнопки + и − меняют баллы на 100. Нажмите на команду, чтобы увидеть состав и переименовать её.</p>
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
          ${mode === 'final' ? `<div class="card special t-navy"><h3>${I.flag}Финал</h3><p>Команды сами пишут ставку — она видна рядом с ответом. Зачёт добавит ставку, незачёт отнимет.</p></div>` : ''}
          <div class="card special t-lime"><h3>${I.check}Как ставить баллы</h3><p>${mode === 'final' || mode === 'auction'
            ? 'Зачёт — плюс ставка, незачёт — минус ставка. В поле «±» можно вписать любое число.'
            : `Сильный ответ — ${q.value}, частично верный — меньше: впишите число в поле «±».`}</p></div>
          <div class="qp-actions" data-p="openbtn"></div>
        </div>
      </div>
      <section class="card answers">
        <div class="card-head"><h2>Ответы команд</h2><span class="muted" data-p="anscount"></span></div>
        <div class="ans-list" data-list="answers"></div>
        <div class="ans-wait" data-p="notyet"></div>
      </section>
    </section>`;
  }
  function specialCtrlHtml(mode, q) {
    const cat = mode === 'cat';
    return `<div class="card special t-${cat ? 'lightblue' : 'purple'}">
      <h3>${cat ? I.cat : I.gavel}${SPECIAL[mode]}</h3>
      <p>${cat ? `Какой команде отдать вопрос? Отвечает только она, за ${q.value}.` : 'Какая команда выиграла торги и сколько поставила?'}</p>
      <div class="special-form">
        <label class="field"><span>Команда</span><select name="target"></select></label>
        ${cat ? '' : `<label class="field field-bet"><span>Ставка</span><input name="bet" type="number" inputmode="numeric" min="0" step="50" value="${q.value}"></label>`}
        <button class="btn btn-primary" type="button" data-act="target">${cat ? 'Отдать вопрос' : 'Отвечает она'}</button>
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
  function teamRowsHtml() {
    const list = ranking(true);
    return list.map((r) => {
      const open = S.openTeams.has(r.tid);
      const crew = membersOf(r.tid);
      return `<li class="trow${open ? ' open' : ''}">
        <div class="trow-main">
          <span class="lb-place">${r.place}</span>
          <button class="trow-name" type="button" data-act="expand" data-tid="${r.tid}" aria-expanded="${open}">${tdot(r.tid)}<span><b>${esc(r.name)}</b><small>${people(r.members)}</small></span>${I.chev}</button>
          <span class="lb-score">${num(r.score)}</span>
          <span class="ptools">
            <button class="g g-icon" type="button" data-act="adj" data-tid="${r.tid}" data-v="-100" title="Минус 100" aria-label="Минус 100 команде ${esc(r.name)}">${I.minus}</button>
            <button class="g g-icon" type="button" data-act="adj" data-tid="${r.tid}" data-v="100" title="Плюс 100" aria-label="Плюс 100 команде ${esc(r.name)}">${I.plus}</button>
          </span>
        </div>
        ${open ? `<div class="trow-more">
          <button class="btn-link small" type="button" data-act="rename" data-tid="${r.tid}">${I.pen}<span>Переименовать</span></button>
          ${crew.length ? `<ul class="crew">${crew.map((m) => `<li><span>${esc(m.name)}</span><button class="g g-icon g-del" type="button" data-act="kick" data-uid="${esc(m.uid)}" title="Удалить из игры" aria-label="Удалить ${esc(m.name)} из игры">${I.x}</button></li>`).join('')}</ul>`
            : '<p class="muted small">В команде пока никого.</p>'}
        </div>` : ''}
      </li>`;
    }).join('');
  }
  function patchAdmin(cur) {
    const st = S.state;
    const nPlayers = Object.keys(S.players).length;
    put('pcount', people(nPlayers));
    put('tlist', teamRowsHtml());
    put('joinurl', esc(shortUrl()));
    root.querySelectorAll('[data-p="joinurl"]').forEach((a) => { a.href = joinUrl(); });
    put('menu', `${st.ended
      ? `<button type="button" data-act="resume">${I.play}<span>Продолжить игру</span></button>`
      : `<button type="button" data-act="end">${I.trophy}<span>Завершить игру и показать рейтинг</span></button>`}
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
    put('openpill', cur.open ? `<span class="pill-open">${I.unlock}Приём ответов открыт</span>` : `<span class="pill-closed">${I.lock}${waitingTarget ? 'Выберите команду' : 'Приём закрыт'}</span>`);
    put('openbtn', (waitingTarget ? '' : (cur.open
      ? `<button class="btn btn-ghost" type="button" data-act="close">${I.lock}<span>Закрыть приём ответов</span></button>`
      : `<button class="btn btn-ghost" type="button" data-act="reopen">${I.unlock}<span>Открыть приём снова</span></button>`))
      + `<button class="btn btn-lime" type="button" data-act="back">${I.check}<span>Готово — к табло</span></button>`);
    if (isTargeted(mode)) {
      const sel = root.querySelector('select[name="target"]');
      if (sel) {
        const opts = teams();
        const sig = opts.map((t) => t.tid + ':' + t.name + ':' + membersOf(t.tid).length).join('|') + '#' + (cur.target || '');
        if (sel.__sig !== sig) {
          const keep = sel.__sig ? sel.value : (cur.target || '');
          sel.__sig = sig;
          const t = totals();
          sel.innerHTML = '<option value="">— выберите —</option>' + opts
            .map((o) => `<option value="${o.tid}">${esc(o.name)} · ${num(t[o.tid] || 0)} · ${people(membersOf(o.tid).length)}</option>`).join('');
          sel.value = keep || cur.target || '';
        }
      }
      put('targetinfo', cur.target ? `Отвечает команда <b>${esc(teamName(cur.target))}</b>${mode === 'auction' ? `, ставка ${esc(cur.bet)}` : ''}. Можно поменять.` : '');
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
    const entries = Object.entries(ans).filter(([tid, a]) => a && typeof a === 'object' && TEAM_DEFS.some((t) => t.tid === tid))
      .sort((x, y) => x[0].localeCompare(y[0]));
    const seen = new Set();
    for (const [tid, a] of entries) {
      seen.add(tid);
      let row = box.querySelector(`.ans[data-tid="${tid}"]`);
      if (!row) {
        row = document.createElement('div');
        row.className = 'ans';
        row.dataset.tid = tid;
        row.innerHTML = `<div class="ans-main">
            <div class="ans-meta" data-x="meta"></div>
            <p class="ans-text" data-x="text"></p>
          </div>
          <div class="ans-grade">
            <div class="ans-btns" data-x="btns"></div>
            <form class="ans-custom" data-form="custom" data-tid="${tid}" novalidate>
              <input name="v" type="number" inputmode="numeric" step="50" placeholder="±" aria-label="Свои баллы">
              <button class="g" type="submit">OK</button>
            </form>
            <div class="ans-cur" data-x="cur"></div>
          </div>`;
        const next = Array.from(box.children).find((el) => el.dataset.tid > tid);
        box.insertBefore(row, next || null);
      }
      const g = grades[tid];
      const [plus, minus] = gradeValues(q, cur, mode, a);
      part(row, 'meta', `${tdot(tid)}<b>${esc(teamName(tid))}</b>${a.byName ? `<span class="muted">отправил(а) ${esc(a.byName)}</span>` : ''}<span class="muted">${clock(a.at)}</span>${mode === 'final' ? `<span class="chip">ставка ${esc(a.bet || 0)}</span>` : ''}`);
      part(row, 'text', esc(a.text));
      part(row, 'btns', `<button class="g g-yes${g != null && g === plus ? ' on' : ''}" type="button" data-act="grade" data-tid="${tid}" data-v="${plus}">${I.check}<span>${signed(plus)}</span></button>
        <button class="g g-no${g != null && g === minus && g !== plus ? ' on' : ''}" type="button" data-act="grade" data-tid="${tid}" data-v="${minus}">${I.x}<span>${minus ? signed(minus) : '0'}</span></button>`);
      part(row, 'cur', g == null ? '' : `<span class="ans-score ${g > 0 ? 'plus' : g < 0 ? 'minus' : 'zero'}">${signed(g)}</span>
        <button class="btn-link small" type="button" data-act="ungrade" data-tid="${tid}">сбросить</button>`);
      row.classList.toggle('graded', g != null);
    }
    box.querySelectorAll('.ans').forEach((row) => { if (!seen.has(row.dataset.tid)) row.remove(); });
    const graded = entries.filter(([tid]) => grades[tid] != null).length;
    const pool = isTargeted(mode) ? (cur.target ? [cur.target] : []) : activeTeams().map((t) => t.tid);
    put('anscount', entries.length ? `${entries.length}${pool.length > 1 ? ' из ' + pool.length : ''} · оценено ${graded}` : '');
    const missing = pool.filter((tid) => !ans[tid]);
    put('notyet', missing.length
      ? `<p class="muted small">${cur.open ? 'Ещё пишут' : 'Не ответили'}: ${missing.map((tid) => `<span class="chip">${tdot(tid)}${esc(teamName(tid))}</span>`).join(' ')}</p>`
      : (entries.length ? '' : `<p class="muted">${isTargeted(mode) && !cur.target ? 'Сначала выберите команду.' : 'Ответов пока нет.'}</p>`));
  }

  async function openQuestion(id) {
    if ((S.state.played || {})[id] && !window.confirm('Этот кейс уже сыгран. Открыть его снова?')) return;
    const mode = modeOf(id);
    await store.set('state/current', { id, mode, open: !isTargeted(mode), startedAt: store.TS });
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
  async function setTarget() {
    const cur = current();
    if (!cur) return;
    const sel = root.querySelector('select[name="target"]');
    const tid = sel && sel.value;
    if (!tid) { toast('Выберите команду'); return; }
    const upd = { 'state/current/target': tid, 'state/current/open': true };
    if (curMode(cur) === 'auction') {
      const bet = Math.round(Number(root.querySelector('input[name="bet"]').value));
      if (!(bet > 0)) { toast('Укажите ставку'); return; }
      upd['state/current/bet'] = bet;
    }
    await store.update(upd);
  }
  async function grade(tid, v) {
    const cur = current();
    if (!cur) return;
    const path = `grades/${cur.id}/${tid}`;
    const now = S.grades[cur.id] && S.grades[cur.id][tid];
    if (now === v) await store.remove(path); else await store.set(path, v);
  }

  // ================= ЭКРАН =================
  function renderScreen() {
    if (!S.loaded.state || !S.loaded.players) { mount('s:wait', loadingHtml()); return; }
    const st = S.state;
    const cur = current();
    if (st.ended) {
      mount('s:ended', `<div class="sc sc-end">
          ${logo('sc-logo')}
          <h1 class="enter">Итоговый рейтинг</h1>
          <div class="podium" data-p="podium"></div>
          <ol class="lb lb-screen" data-p="lb"></ol>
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
        </div>`);
    }
    patchScreen(cur);
  }
  function patchScreen(cur) {
    put('pcount', `${people(Object.keys(S.players).length)} в игре`);
    put('url', esc(shortUrl()));
    put('board', boardHtml(false));
    if (S.state.ended) {
      const list = ranking(false);
      put('lb', list.length > 3 ? lbRows(list.slice(3), null) : '');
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
    if (!cur) { put('lb', lbRows(ranking(true), null)); return; }
    const mode = curMode(cur);
    const answered = Object.keys((S.answered && S.answered[cur.id]) || {}).filter((tid) => TEAM_DEFS.some((t) => t.tid === tid));
    let html;
    if (isTargeted(mode)) {
      const ico = mode === 'cat' ? I.cat : I.gavel;
      if (!cur.target) {
        html = `<div class="sc-banner">${ico}<span><b>${SPECIAL[mode]}!</b> ${mode === 'cat'
          ? 'Ведущий выбирает, какой команде достанется вопрос.' : 'Торгуйтесь — отвечает команда, которая поставит больше.'}</span></div>`;
      } else {
        const done = answered.includes(cur.target);
        html = `<div class="sc-banner">${ico}<span>Отвечает команда <b>${esc(teamName(cur.target))}</b>${mode === 'auction' && cur.bet ? `, ставка ${esc(cur.bet)}` : ''}${done ? ' · ответ получен' : ''}</span></div>`;
      }
    } else {
      const pool = activeTeams();
      html = `<div class="sc-teams">${pool.map((t) => `<span class="sc-team t-${t.color}${answered.includes(t.tid) ? ' done' : ''}">${blob()}<span>${esc(t.name)}</span>${answered.includes(t.tid) ? I.check : ''}</span>`).join('')}</div>`;
    }
    if (!cur.open && !(isTargeted(mode) && !cur.target)) html = `<div class="sc-closed">${I.lock}Приём ответов закрыт</div>` + html;
    put('status', html);
  }

  // ---------- события ----------
  const ACTIONS = {
    rules: () => openRules(),
    leave: () => {
      if (!window.confirm('Выйти из команды и выбрать другую? Баллы останутся у команды.')) return;
      store.update({ [`players/${S.uid}`]: null }).catch(fail);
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
    grade: (b) => grade(b.dataset.tid, Number(b.dataset.v)).catch(fail),
    ungrade: (b) => { const cur = current(); if (cur) store.remove(`grades/${cur.id}/${b.dataset.tid}`).catch(fail); },
    adj: (b) => {
      const now = Number(S.grades.adj && S.grades.adj[b.dataset.tid]) || 0;
      const v = now + Number(b.dataset.v);
      store.set(`grades/adj/${b.dataset.tid}`, v === 0 ? null : v).catch(fail);
    },
    expand: (b) => {
      const tid = b.dataset.tid;
      if (S.openTeams.has(tid)) S.openTeams.delete(tid); else S.openTeams.add(tid);
      changed();
    },
    rename: (b) => {
      const tid = b.dataset.tid;
      const def = TEAM_DEFS.find((t) => t.tid === tid);
      const name = window.prompt('Название команды', teamName(tid));
      if (name == null) return;
      const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40);
      store.set(`teams/${tid}`, clean && clean !== def.name ? { name: clean } : null).catch(fail);
    },
    kick: (b) => {
      if (!window.confirm(`Удалить «${playerName(b.dataset.uid)}» из игры? Баллы останутся у команды.`)) return;
      store.update({ [`players/${b.dataset.uid}`]: null }).catch(fail);
    },
    end: () => { closeMenu(); store.update({ 'state/current': null, 'state/ended': true }).catch(fail); },
    resume: () => { closeMenu(); store.set('state/ended', null).catch(fail); },
    reset: () => {
      closeMenu();
      if (!window.confirm('Начать новую игру? Игроки, ответы и баллы удалятся. Названия команд останутся.')) return;
      store.update({ players: null, answers: null, answered: null, grades: null, state: null }).then(() => toast('Новая игра: игроки могут подключаться')).catch(fail);
    },
  };
  const FORMS = {
    reg: submitReg,
    answer: submitAnswer,
    pin: submitPin,
    custom: (f) => {
      const v = Math.round(Number(f.v.value));
      if (f.v.value === '' || !Number.isFinite(v)) { toast('Введите число баллов'); return; }
      const cur = current();
      if (!cur) return;
      store.set(`grades/${cur.id}/${f.dataset.tid}`, v).then(() => { f.v.value = ''; }).catch(fail);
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
    store.sub('teams', (v) => { S.teams = v || {}; changed(); }, onErr('teams'));
    store.sub('grades', (v) => { S.grades = v || {}; changed(); }, onErr('grades'));
    store.sub('answered', (v) => { S.answered = v || {}; changed(); }, onErr('answered'));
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
