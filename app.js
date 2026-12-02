/* FlowBlock – Oberfläche. Alle Daten bleiben lokal im Browser (localStorage). */
(function () {
  'use strict';
  const { dkey, parseKey, addDays, nextWorkday, hm, parseHM, ceil5, parseICS, eventsForDay, freeSlots, placeTasks, replan } = FB;

  const KEY = 'flowblock.v1';
  const DEF = () => ({
    v: 1, settings: { ws: '08:30', we: '17:15', workdays: [1, 2, 3, 4, 5] },
    tasks: [], events: [], calUpdated: null, calSource: null, journal: {}, planB: {},
    google: { clientId: '', calId: 'primary' }
  });
  const ENERGY = { high: 'Hoher Fokus', routine: 'Routine', low: 'Niedrige Energie' };
  const ENERGY_SHORT = { high: '🧠 Fokus', routine: '📋 Routine', low: '☕ Locker' };
  const PLACE = { any: 'Überall', desk: 'Schreibtisch', site: 'Vor Ort' };
  const WD = [['Mo', 1], ['Di', 2], ['Mi', 3], ['Do', 4], ['Fr', 5], ['Sa', 6], ['So', 0]];
  const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

  let S = load();
  let view = dkey(new Date());
  let sheetEl = null, timerId = null, wakeLock = null;

  /* ---------- Speicher ---------- */
  function merge(r) {
    const d = DEF();
    return Object.assign(d, r, { settings: Object.assign(d.settings, r.settings), google: Object.assign(d.google, r.google) });
  }
  function load() {
    try {
      const r = JSON.parse(localStorage.getItem(KEY));
      if (r && r.v === 1) return merge(r);
    } catch (e) { /* leer */ }
    return DEF();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast('Speichern nicht möglich – Browser-Speicher voll?'); }
  }

  /* ---------- Helfer ---------- */
  const today = () => dkey(new Date());
  const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dur = (m) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min');
  const ws = () => parseHM(S.settings.ws);
  const we = () => parseHM(S.settings.we);
  const focusIds = (day) => (S.journal[day] || {}).focus || [];
  const prioOf = (t) => (focusIds(t.day).includes(t.id) ? 3 : t.prio);
  const busyOf = (day) => eventsForDay(S.events, day);
  const longDate = (k) => parseKey(k).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const wdName = (k) => parseKey(k).toLocaleDateString('de-DE', { weekday: 'long' });
  const wdShort = (k) => parseKey(k).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');
  const weekOf = (k) => { const off = (parseKey(k).getDay() + 6) % 7; return Array.from({ length: 7 }, (_, i) => addDays(k, i - off)); };

  let toastT;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3400);
  }

  /* Offene Aufgaben vergangener Tage ziehen still auf heute – ohne „Überfällig“-Zähler. */
  function carryOver() {
    const t0 = today(); let n = 0;
    S.tasks.forEach((t) => { if (!t.done && t.day < t0) { t.day = t0; n++; } });
    if (n) save();
  }

  /* ---------- Tagesansicht ---------- */
  function layout(key) {
    const evs = busyOf(key);
    const isToday = key === today();
    const from = isToday ? Math.min(we(), Math.max(ws(), ceil5(nowMin()))) : ws();
    const open = S.tasks.filter((t) => t.day === key && !t.done);
    const res = placeTasks(open, evs, from, we(), prioOf);
    const free = freeSlots(evs, from, we()).reduce((a, [s, e]) => a + e - s, 0);
    const planned = open.reduce((a, t) => a + t.dur, 0);
    return { evs, res, free, planned, done: S.tasks.filter((t) => t.day === key && t.done), isToday };
  }

  function tipFor(L) {
    if (!L.isToday) return '';
    if ((S.planB[view] || 0) >= 2) return 'Heute schon mehrfach neu sortiert: Plane nach langen Terminblöcken einen 15-Minuten-Puffer ein.';
    if (L.res.placed.filter((p) => p.t.dur <= 15).length >= 3) return 'Mehrere Kleinaufgaben (≤ 15 Min.): Bündle sie in einem gemeinsamen Block.';
    return '';
  }

  function taskCard(t, over) {
    const meta = [dur(t.dur), ENERGY_SHORT[t.energy], t.place !== 'any' ? '📍 ' + PLACE[t.place] : '', prioOf(t) === 3 ? '★' : '']
      .filter(Boolean).join(' · ');
    const now = !over && !t.done && view === today() && t._s !== undefined && nowMin() >= t._s && nowMin() < t._e;
    return `<div class="card e-${t.energy}${t.done ? ' done' : ''}${over ? ' over' : ''}${now ? ' now' : ''}">
      <button class="check" data-act="toggle" data-id="${t.id}" aria-label="${t.done ? 'Wieder öffnen' : 'Erledigt'}: ${esc(t.title)}"><span>✓</span></button>
      <button class="body" data-act="edit" data-id="${t.id}"><div class="title">${esc(t.title)}</div><div class="meta">${meta}</div></button>
      ${!t.done && t.energy === 'high' && t.dur >= 30 ? `<button class="play" data-act="timer" data-id="${t.id}" aria-label="Fokus-Timer starten">▶</button>` : ''}
    </div>`;
  }

  function render() {
    const L = layout(view);
    const isT = view === today();
    const rows = [
      ...L.evs.map((e) => ({
        s: e.s, e: e.e,
        html: `<div class="card event"><div class="body" style="cursor:default"><div class="title">${esc(e.title)}</div><small>Termin · ${dur(Math.max(0, e.e - e.s))}</small></div></div>`
      })),
      ...L.res.placed.map((p) => { p.t._s = p.s; p.t._e = p.e; return { s: p.s, e: p.e, html: taskCard(p.t, false) }; })
    ].sort((a, b) => a.s - b.s);

    let tl = '';
    let prevEnd = null;
    rows.forEach((r) => {
      if (prevEnd !== null && r.s - prevEnd >= 15) tl += `<div class="gap">frei · ${dur(r.s - prevEnd)}</div>`;
      tl += `<div class="slot"><div class="tcol"><b>${hm(r.s)}</b>${hm(r.e)}</div>${r.html}</div>`;
      prevEnd = Math.max(prevEnd === null ? 0 : prevEnd, r.e);
    });

    const pct = L.planned === 0 ? 0 : L.free === 0 ? 100 : Math.min(100, Math.round((L.planned / L.free) * 100));
    const over = L.planned > L.free;
    const tip = tipFor(L);
    const days = weekOf(view).map((k) => {
      const has = S.tasks.some((t) => t.day === k && !t.done) || busyOf(k).length > 0;
      return `<button class="day${k === view ? ' sel' : ''}${k === today() ? ' today' : ''}${has ? ' has' : ''}" data-act="pick" data-day="${k}" aria-label="${esc(wdName(k) + ', ' + longDate(k))}">
        <small>${esc(wdShort(k))}</small><b>${parseKey(k).getDate()}</b><i></i></button>`;
    }).join('');
    const title = isT ? 'Heute' : view === addDays(today(), 1) ? 'Morgen' : wdName(view);
    const overHint = isT ? 'Passt heute nicht mehr' : 'Passt an diesem Tag nicht mehr';

    document.getElementById('app').innerHTML = `
      <div class="head">
        <div class="t"><h1>${esc(title)}</h1><div class="sub">${esc(isT ? wdName(view) + ', ' + longDate(view) : longDate(view))}</div></div>
        ${S.google.clientId ? '<button class="icon-btn" data-act="gsync" aria-label="Google Kalender synchronisieren">↻</button>' : ''}
        <button class="icon-btn" data-act="settings" aria-label="Einstellungen">⚙</button>
      </div>
      <div class="week">
        <button class="nav" data-act="prevw" aria-label="Vorherige Woche">‹</button>
        <div class="days">${days}</div>
        <button class="nav" data-act="nextw" aria-label="Nächste Woche">›</button>
      </div>
      <div class="cap${over ? ' over' : ''}">
        <div class="cap-top"><b>${dur(L.free)} frei</b><span>${dur(L.planned)} geplant</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        ${over ? `<p class="hint">${isT ? 'Mehr geplant, als Platz ist – „Tag neu sortieren“ verteilt den Rest.' : 'Mehr geplant, als Platz ist.'}</p>` : ''}
      </div>
      ${tip ? `<div class="tip">${esc(tip)}</div>` : ''}
      <div class="tl">${tl || `<div class="empty"><b>Nichts geplant</b>Mit ＋ eine Aufgabe anlegen.</div>`}</div>
      ${L.res.overflow.length ? `<div class="h2">${overHint}</div><div class="tl">${L.res.overflow.map((t) => `<div class="slot"><div class="tcol"></div>${taskCard(t, true)}</div>`).join('')}</div>` : ''}
      ${L.done.length ? `<div class="h2">Erledigt · ${L.done.length}</div><div class="tl">${L.done.map((t) => `<div class="slot"><div class="tcol"></div>${taskCard(t, false)}</div>`).join('')}</div>` : ''}
      <nav class="dock"><div class="dock-in">
        ${isT ? `<button class="sq" data-act="morning" aria-label="Morgen-Fokus">☀</button>
          <button class="main" data-act="planb">↻ Tag neu sortieren</button>
          <button class="sq" data-act="evening" aria-label="Abend-Abschluss">🌙</button>` : '<button class="main" data-act="add">+ Aufgabe hinzufügen</button>'}
        ${isT ? '<button class="sq add" data-act="add" aria-label="Aufgabe hinzufügen">+</button>' : ''}
      </div></nav>`;
  }

  /* ---------- Sheets ---------- */
  function openSheet(html) {
    closeSheet();
    const b = document.createElement('div');
    b.className = 'backdrop';
    b.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    b.addEventListener('click', (e) => { if (e.target === b) closeSheet(); });
    document.body.appendChild(b);
    sheetEl = b;
    return b.firstElementChild;
  }
  function closeSheet() {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (wakeLock) { try { wakeLock.release(); } catch (e) { /* egal */ } wakeLock = null; }
    if (sheetEl) { sheetEl.remove(); sheetEl = null; }
  }
  const chips = (name, opts, sel) => `<div class="chips">${opts.map(([v, l]) =>
    `<label><input type="radio" name="${name}" value="${v}"${String(v) === String(sel) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;

  function taskSheet(id) {
    const t = id ? S.tasks.find((x) => x.id === id) : null;
    const d = t || { title: '', dur: 30, energy: 'routine', place: 'any', prio: 2, day: view < today() ? today() : view };
    const durs = [15, 30, 45, 60, 90, 120];
    if (!durs.includes(d.dur)) { durs.push(d.dur); durs.sort((a, b) => a - b); }
    const el = openSheet(`<h2>${t ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}</h2>
      <form id="tf">
        <div class="field"><label for="f-title">Was?</label><input type="text" id="f-title" name="title" value="${esc(d.title)}" required maxlength="120" autocomplete="off"></div>
        <div class="field"><span class="lbl">Dauer</span>${chips('dur', durs.map((m) => [m, m >= 60 ? (m / 60) + ' h' : m + ' min']), d.dur)}</div>
        <div class="field"><span class="lbl">Energiebedarf</span>${chips('energy', Object.entries(ENERGY), d.energy)}</div>
        <div class="field"><span class="lbl">Ort</span>${chips('place', Object.entries(PLACE), d.place)}</div>
        <div class="field"><span class="lbl">Priorität</span>${chips('prio', [[3, 'Hoch'], [2, 'Normal'], [1, 'Niedrig']], d.prio)}</div>
        <div class="field"><label for="f-day">Tag</label><input type="date" id="f-day" name="day" value="${d.day}" required></div>
        <div class="actions">${t ? '<button type="button" class="btn danger" data-sheet="del">Löschen</button>' : ''}
          <button type="button" class="btn" data-sheet="close">Abbrechen</button>
          <button type="submit" class="btn primary">Speichern</button></div>
      </form>`);
    el.querySelector('#tf').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const title = String(f.get('title')).trim();
      if (!title) return;
      const next = { title, dur: +f.get('dur'), energy: f.get('energy'), place: f.get('place'), prio: +f.get('prio'), day: f.get('day') || today() };
      if (t) Object.assign(t, next);
      else S.tasks.push(Object.assign({ id: uid(), done: false }, next));
      if (next.day !== view) view = next.day;
      save(); closeSheet(); render();
    });
    if (!t) setTimeout(() => { const i = el.querySelector('#f-title'); if (i) i.focus(); }, 50);
    sheetEl.dataset.task = id || '';
  }

  function morningSheet() {
    const t0 = today();
    const L = layout(t0);
    const open = S.tasks.filter((t) => t.day === t0 && !t.done);
    const cur = focusIds(t0);
    const el = openSheet(`<h2>☀ Morgen-Fokus</h2>
      <p>Heute hast du <b>${dur(L.free)}</b> freie Zeit zwischen Terminen. Wähle höchstens zwei Kernprioritäten.</p>
      ${open.length ? `<div class="chips" id="fp">${open.map((t) => `<label><input type="checkbox" value="${t.id}"${cur.includes(t.id) ? ' checked' : ''}><span>${esc(t.title)}</span></label>`).join('')}</div>`
        : '<p class="note">Noch keine offenen Aufgaben für heute. Lege zuerst welche an.</p>'}
      <div class="actions"><button class="btn" data-sheet="close">Schließen</button>
        ${open.length ? '<button class="btn primary" data-sheet="setfocus">Festlegen</button>' : ''}</div>`);
    const boxes = [...el.querySelectorAll('#fp input')];
    boxes.forEach((b) => b.addEventListener('change', () => {
      if (boxes.filter((x) => x.checked).length > 2) { b.checked = false; toast('Maximal zwei Kernprioritäten.'); }
    }));
  }

  function patternLine() {
    const since = Date.now() - 28 * 86400000;
    const hours = new Array(25).fill(0);
    let n = 0;
    S.tasks.forEach((t) => { if (t.done && t.energy === 'high' && t.doneAt > since) { hours[new Date(t.doneAt).getHours()]++; n++; } });
    if (n < 5) return '';
    let best = 0, h = 0;
    for (let i = 0; i < 24; i++) if (hours[i] + hours[i + 1] > best) { best = hours[i] + hours[i + 1]; h = i; }
    return `Muster: Fokus-Aufgaben schließt du meist zwischen ${h} und ${h + 2} Uhr ab.`;
  }

  function eveningSheet() {
    const t0 = today();
    const L = layout(t0);
    const mins = L.done.reduce((a, t) => a + t.dur, 0);
    const open = S.tasks.filter((t) => t.day === t0 && !t.done).length;
    const j = S.journal[t0] || {};
    const pat = patternLine();
    openSheet(`<h2>🌙 Abend-Abschluss</h2>
      ${L.done.length ? `<p>Trotz Unterbrechungen geschafft: <b>${L.done.length} ${L.done.length === 1 ? 'Aufgabe' : 'Aufgaben'}</b> (${dur(mins)}).</p>
        <ul class="plain">${L.done.map((t) => `<li>${esc(t.title)}</li>`).join('')}</ul>` : '<p>Heute wurde nichts abgehakt – auch das ist ein Tag. Morgen geht es neu los.</p>'}
      ${pat ? `<p class="note">${esc(pat)}</p>` : ''}
      <div class="field" style="margin-top:12px"><label for="f-note">Ein Satz zum Tag (optional)</label><input type="text" id="f-note" maxlength="200" value="${esc(j.note || '')}"></div>
      <div class="actions"><button class="btn" data-sheet="close">Schließen</button>
        <button class="btn primary" data-sheet="finish">${open ? `Rest (${open}) auf morgen · Feierabend` : 'Feierabend'}</button></div>`);
  }

  function timerSheet(id) {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) return;
    const endAt = Date.now() + t.dur * 60000;
    const el = openSheet(`<h2>Fokus: ${esc(t.title)}</h2>
      <div class="timer" id="clock">${String(t.dur).padStart(2, '0')}:00</div>
      <p class="note" style="text-align:center">Schalte am Handy „Nicht stören“ ein – das kann eine Web-App nicht selbst.</p>
      <div class="actions"><button class="btn" data-sheet="close">Abbrechen</button>
        <button class="btn primary" data-sheet="timerdone" data-id="${t.id}">Erledigt</button></div>`);
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wakeLock = w; }).catch(() => {});
    const clock = el.querySelector('#clock');
    timerId = setInterval(() => {
      const left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      clock.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
      if (left === 0) {
        clearInterval(timerId); timerId = null;
        if (navigator.vibrate) navigator.vibrate([300, 100, 300]);
        toast('Fokus-Block geschafft!');
      }
    }, 500);
  }

  function settingsSheet() {
    const s = S.settings, g = S.google;
    const calLine = S.calUpdated
      ? `${S.events.length} Termine (${S.calSource === 'google' ? 'Google' : 'Datei'}) · Stand ${new Date(S.calUpdated).toLocaleString('de-DE')}`
      : 'Noch kein Kalender verknüpft.';
    openSheet(`<h2>Einstellungen</h2>
      <div class="field"><label for="s-ws">Arbeitsbeginn</label><input type="time" id="s-ws" value="${s.ws}"></div>
      <div class="field"><label for="s-we">Feierabend</label><input type="time" id="s-we" value="${s.we}"></div>
      <div class="field"><span class="lbl">Arbeitstage</span><div class="chips">${WD.map(([l, v]) =>
        `<label><input type="checkbox" class="wd" value="${v}"${s.workdays.includes(v) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      <div class="actions"><button class="btn primary" data-sheet="savesettings">Speichern</button></div>

      <div class="h2">Google Kalender</div>
      <p class="note">${esc(calLine)}</p>
      <div class="field" style="margin-top:10px"><label for="g-id">OAuth-Client-ID</label><input type="text" id="g-id" value="${esc(g.clientId)}" placeholder="123456-abc.apps.googleusercontent.com" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="field"><label for="g-cal">Kalender (primary = Hauptkalender, sonst Kalender-ID)</label><input type="text" id="g-cal" value="${esc(g.calId)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="actions"><button class="btn primary" data-sheet="gconnect">Mit Google verbinden / synchronisieren</button></div>
      <details><summary>Einmalige Einrichtung (ca. 5 Minuten)</summary><ol>
        <li>Öffne console.cloud.google.com und lege ein neues Projekt an.</li>
        <li>Aktiviere unter „APIs &amp; Dienste“ die <b>Google Calendar API</b>.</li>
        <li>Richte den OAuth-Zustimmungsbildschirm ein (extern, Status „Test“) und trage dein Google-Konto als <b>Testnutzer</b> ein.</li>
        <li>Erstelle unter „Anmeldedaten“ eine <b>OAuth-Client-ID</b> vom Typ „Webanwendung“. Bei „Autorisierte JavaScript-Quellen“ trägst du die Adresse deiner App ein, z. B. <code>https://name.github.io</code> (ohne Pfad).</li>
        <li>Kopiere die Client-ID hierher. Die App bekommt nur Leserechte auf deinen Kalender.</li>
      </ol><p class="note">Der Android-Kalender wird mit abgedeckt, sobald er mit diesem Google-Konto synchronisiert ist.</p></details>

      <div class="h2">Alternativ: Datei (.ics)</div>
      <div class="actions"><label class="btn">Kalenderdatei wählen<input type="file" id="ics" accept=".ics,text/calendar" hidden></label>
        ${S.calUpdated ? '<button class="btn danger" data-sheet="clearcal">Kalender entfernen</button>' : ''}</div>

      <div class="h2">Datensicherung</div>
      <div class="actions"><button class="btn" data-sheet="export">Sichern</button>
        <label class="btn">Wiederherstellen<input type="file" id="bak" accept=".json,application/json" hidden></label></div>
      <p class="note">Alle Daten liegen nur auf diesem Gerät. Sichere sie ab und zu, falls du Browserdaten löschst.</p>
      <div class="actions"><button class="btn" data-sheet="close">Schließen</button></div>`);
    sheetEl.querySelector('#ics').addEventListener('change', importICS);
    sheetEl.querySelector('#bak').addEventListener('change', importBackup);
  }

  /* ---------- Google Kalender (nur lesen) ---------- */
  function loadGis() {
    return new Promise((res, rej) => {
      if (window.google && google.accounts && google.accounts.oauth2) return res();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res();
      s.onerror = () => rej(new Error('Google-Anmeldung nicht ladbar (offline?)'));
      document.head.appendChild(s);
    });
  }
  function requestToken(clientId) {
    return new Promise((res, rej) => {
      const c = google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: (r) => (r.error ? rej(new Error(r.error_description || r.error)) : res(r.access_token)),
        error_callback: (e) => rej(new Error(e && e.type === 'popup_closed' ? 'Anmeldung abgebrochen' : 'Anmeldung fehlgeschlagen (' + ((e && e.type) || 'unbekannt') + ')'))
      });
      c.requestAccessToken();
    });
  }
  async function googleSync() {
    const g = S.google;
    if (!g.clientId) { toast('Trage zuerst die Client-ID ein.'); return settingsSheet(); }
    toast('Verbinde mit Google …');
    try {
      await loadGis();
      const token = await requestToken(g.clientId);
      const from = new Date(); from.setDate(from.getDate() - 7);
      const to = new Date(); to.setDate(to.getDate() + 180);
      const base = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(g.calId || 'primary') + '/events';
      const events = [];
      let pageToken = '';
      for (let i = 0; i < 10; i++) {
        const q = new URLSearchParams({
          singleEvents: 'true', orderBy: 'startTime', maxResults: '500',
          timeMin: from.toISOString(), timeMax: to.toISOString(),
          fields: 'nextPageToken,items(summary,status,transparency,start,end)'
        });
        if (pageToken) q.set('pageToken', pageToken);
        const r = await fetch(base + '?' + q, { headers: { Authorization: 'Bearer ' + token } });
        if (!r.ok) {
          let msg = 'Fehler ' + r.status;
          try { const j = await r.json(); if (j.error && j.error.message) msg += ': ' + j.error.message; } catch (e) { /* egal */ }
          throw new Error(msg);
        }
        const j = await r.json();
        (j.items || []).forEach((it) => {
          if (it.status === 'cancelled' || it.transparency === 'transparent') return;
          if (!it.start || !it.start.dateTime || !it.end || !it.end.dateTime) return; // ganztägig ignorieren
          events.push({ s: Date.parse(it.start.dateTime), e: Date.parse(it.end.dateTime), title: it.summary || 'Termin' });
        });
        pageToken = j.nextPageToken || '';
        if (!pageToken) break;
      }
      S.events = events.sort((a, b) => a.s - b.s);
      S.calUpdated = Date.now(); S.calSource = 'google';
      save(); closeSheet(); render();
      toast(events.length + ' Termine von Google geladen');
    } catch (err) { toast('Google: ' + err.message); }
  }

  /* ---------- Weitere Aktionen ---------- */
  function readFile(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(file); });
  }
  async function importICS(e) {
    const f = e.target.files[0]; if (!f) return;
    try {
      const text = await readFile(f);
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Keine Kalenderdatei');
      S.events = parseICS(text, Date.now() - 7 * 86400000, Date.now() + 180 * 86400000);
      S.calUpdated = Date.now(); S.calSource = 'ics'; save(); closeSheet(); render();
      toast(S.events.length + ' Termine importiert');
    } catch (err) { toast('Import fehlgeschlagen: ' + err.message); }
  }
  async function importBackup(e) {
    const f = e.target.files[0]; if (!f) return;
    try {
      const r = JSON.parse(await readFile(f));
      if (!r || r.v !== 1 || !Array.isArray(r.tasks)) throw new Error('Keine FlowBlock-Sicherung');
      S = merge(r);
      save(); closeSheet(); render(); toast('Daten wiederhergestellt');
    } catch (err) { toast('Wiederherstellen fehlgeschlagen: ' + err.message); }
  }
  function exportBackup() {
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'flowblock-sicherung-' + today() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const opts = () => ({ ws: ws(), we: we(), workdays: S.settings.workdays, prioOf });

  function planB() {
    const t0 = today();
    S.planB[t0] = (S.planB[t0] || 0) + 1;
    const moved = replan(S.tasks, t0, nowMin(), busyOf, opts());
    save(); view = t0; render();
    toast(moved ? `${moved} ${moved === 1 ? 'Aufgabe' : 'Aufgaben'} auf die nächsten Tage verteilt` : 'Alles passt noch in den Tag');
  }

  function sheetAction(act, el) {
    if (act === 'close') return closeSheet();
    if (act === 'del') {
      const id = sheetEl.dataset.task;
      S.tasks = S.tasks.filter((t) => t.id !== id); save(); closeSheet(); render();
    } else if (act === 'setfocus') {
      const t0 = today();
      const ids = [...sheetEl.querySelectorAll('#fp input:checked')].map((i) => i.value);
      (S.journal[t0] = S.journal[t0] || {}).focus = ids; save(); closeSheet(); render();
      toast(ids.length ? 'Kernprioritäten gesetzt' : 'Keine Kernpriorität gewählt');
    } else if (act === 'finish') {
      const t0 = today();
      const note = sheetEl.querySelector('#f-note').value.trim();
      (S.journal[t0] = S.journal[t0] || {}).note = note;
      const nd = nextWorkday(t0, S.settings.workdays);
      S.tasks.forEach((t) => { if (t.day === t0 && !t.done) t.day = nd; });
      replan(S.tasks, nd, null, busyOf, opts());
      save(); closeSheet(); render(); toast('Sauberer Schnitt. Schönen Feierabend!');
    } else if (act === 'timerdone') {
      const t = S.tasks.find((x) => x.id === el.dataset.id);
      if (t) { t.done = true; t.doneAt = Date.now(); save(); }
      closeSheet(); render();
    } else if (act === 'savesettings') {
      const a = sheetEl.querySelector('#s-ws').value, b = sheetEl.querySelector('#s-we').value;
      const wd = [...sheetEl.querySelectorAll('.wd:checked')].map((x) => +x.value);
      if (!a || !b || parseHM(b) - parseHM(a) < 240) return toast('Der Arbeitstag muss mindestens 4 Stunden lang sein.');
      if (!wd.length) return toast('Mindestens ein Arbeitstag.');
      S.settings = { ws: a, we: b, workdays: wd }; save(); closeSheet(); render(); toast('Gespeichert');
    } else if (act === 'gconnect') {
      S.google = { clientId: sheetEl.querySelector('#g-id').value.trim(), calId: sheetEl.querySelector('#g-cal').value.trim() || 'primary' };
      save();
      if (!S.google.clientId) return toast('Bitte Client-ID eintragen.');
      googleSync();
    } else if (act === 'clearcal') {
      S.events = []; S.calUpdated = null; S.calSource = null; save(); closeSheet(); render(); toast('Kalender entfernt');
    } else if (act === 'export') exportBackup();
  }

  /* ---------- Events ---------- */
  document.addEventListener('click', (e) => {
    const sh = e.target.closest('[data-sheet]');
    if (sh && sheetEl) return sheetAction(sh.dataset.sheet, sh);
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'toggle') {
      const t = S.tasks.find((x) => x.id === b.dataset.id);
      if (t) { t.done = !t.done; t.doneAt = t.done ? Date.now() : null; save(); render(); }
    } else if (act === 'edit') taskSheet(b.dataset.id);
    else if (act === 'add') taskSheet();
    else if (act === 'pick') { view = b.dataset.day; render(); }
    else if (act === 'prevw') { view = addDays(view, -7); render(); }
    else if (act === 'nextw') { view = addDays(view, 7); render(); }
    else if (act === 'planb') planB();
    else if (act === 'morning') morningSheet();
    else if (act === 'evening') eveningSheet();
    else if (act === 'timer') timerSheet(b.dataset.id);
    else if (act === 'settings') settingsSheet();
    else if (act === 'gsync') googleSync();
  });

  function refresh() { if (!sheetEl) { carryOver(); render(); } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(refresh, 60000);

  carryOver();
  render();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
