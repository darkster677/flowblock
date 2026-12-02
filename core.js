/* FlowBlock – Kernlogik: Datum, Kalender-Import (.ics) und Tagesplaner.
   Läuft im Browser (window.FB) und in Node (für Tests). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- Datum-Helfer ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const dkey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dkey(d); };
  const isWorkday = (k, wd) => wd.includes(parseKey(k).getDay());
  function nextWorkday(k, wd) {
    let n = addDays(k, 1), i = 0;
    while (!isWorkday(n, wd) && i < 14) { n = addDays(n, 1); i++; }
    return n;
  }
  const hm = (min) => pad(Math.floor(min / 60)) + ':' + pad(min % 60);
  const parseHM = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const ceil5 = (m) => Math.ceil(m / 5) * 5;

  /* ---------- ICS-Import ---------- */
  function tzOffset(ts, tz) {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
    const p = {};
    f.formatToParts(new Date(ts)).forEach((x) => (p[x.type] = x.value));
    const asUTC = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return asUTC - Math.floor(ts / 1000) * 1000;
  }
  function zonedToMs(y, mo, d, h, mi, s, tz) {
    try {
      const guess = Date.UTC(y, mo - 1, d, h, mi, s);
      let t = guess - tzOffset(guess, tz);
      t = guess - tzOffset(t, tz);
      return t;
    } catch (e) { return null; }
  }
  function icsDate(val, params) {
    val = (val || '').trim();
    let m = /^(\d{4})(\d\d)(\d\d)$/.exec(val);
    if (m) return { ms: new Date(+m[1], m[2] - 1, +m[3]).getTime(), allDay: true };
    m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)?(Z)?$/.exec(val);
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], s = +(m[6] || 0);
    if (m[7]) return { ms: Date.UTC(y, mo - 1, d, h, mi, s), allDay: false };
    if (params && params.TZID) {
      const t = zonedToMs(y, mo, d, h, mi, s, params.TZID);
      if (t !== null) return { ms: t, allDay: false };
    }
    return { ms: new Date(y, mo - 1, d, h, mi, s).getTime(), allDay: false };
  }
  const unesc = (s) => (s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  const DAYMAP = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

  function ruleMatches(freq, interval, byday, start, d, i) {
    switch (freq) {
      case 'DAILY': return i % interval === 0;
      case 'WEEKLY': {
        const wk = Math.floor((i + ((start.getDay() + 6) % 7)) / 7);
        if (wk % interval !== 0) return false;
        return byday.length ? byday.includes(d.getDay()) : d.getDay() === start.getDay();
      }
      case 'MONTHLY': {
        const md = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
        return md % interval === 0 && d.getDate() === start.getDate();
      }
      case 'YEARLY':
        return d.getMonth() === start.getMonth() && d.getDate() === start.getDate() &&
          (d.getFullYear() - start.getFullYear()) % interval === 0;
      default: return i === 0;
    }
  }

  function occurrences(startMs, dur, rrule, from, to) {
    const rule = {};
    rrule.split(';').forEach((p) => { const [k, v] = p.split('='); rule[k] = v; });
    const interval = Math.max(1, +(rule.INTERVAL || 1));
    const count = rule.COUNT ? +rule.COUNT : Infinity;
    let until = Infinity;
    if (rule.UNTIL) {
      const u = icsDate(rule.UNTIL, {});
      if (u) until = u.allDay ? u.ms + 86399999 : u.ms;
    }
    const byday = (rule.BYDAY || '').split(',').filter(Boolean)
      .map((x) => DAYMAP[x.slice(-2)]).filter((x) => x !== undefined);
    const start = new Date(startMs);
    const h = start.getHours(), mi = start.getMinutes(), sec = start.getSeconds();
    const base = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    let i0 = 0;
    if (count === Infinity) i0 = Math.max(0, Math.floor((from - base.getTime()) / 86400000) - 2);
    let n = 0;
    const out = [];
    for (let i = i0; i < i0 + 4000; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi, sec).getTime();
      if (t > to || t > until) break;
      if (!ruleMatches(rule.FREQ, interval, byday, start, d, i)) continue;
      n++;
      if (n > count) break;
      if (t + dur >= from) out.push(t);
    }
    return out;
  }

  /* Liest .ics-Text und gibt alle Termine im Zeitraum [fromMs, toMs] als {s,e,title} (ms) zurück. */
  function parseICS(text, fromMs, toMs) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const raw = [];
    let cur = null;
    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
      if (line === 'END:VEVENT') { if (cur) raw.push(cur); cur = null; continue; }
      if (!cur) continue;
      const i = line.indexOf(':');
      if (i < 0) continue;
      const parts = line.slice(0, i).split(';');
      const name = parts[0].toUpperCase();
      const val = line.slice(i + 1);
      const params = {};
      parts.slice(1).forEach((p) => { const [k, v] = p.split('='); params[k.toUpperCase()] = (v || '').replace(/"/g, ''); });
      if (name === 'EXDATE') {
        val.split(',').forEach((v) => { const d = icsDate(v, params); if (d) cur.exdates.push(d.ms); });
      } else cur[name] = { val, params };
    }
    // Einzeländerungen an Serienterminen: Original-Termin dann nicht doppelt zeigen
    const overridden = new Set();
    raw.forEach((ev) => {
      if (ev['RECURRENCE-ID'] && ev.UID) {
        const r = icsDate(ev['RECURRENCE-ID'].val, ev['RECURRENCE-ID'].params);
        if (r) overridden.add(ev.UID.val + '|' + r.ms);
      }
    });
    const out = [];
    for (const ev of raw) {
      if (!ev.DTSTART) continue;
      if (ev.STATUS && /CANCELLED/i.test(ev.STATUS.val)) continue;
      const ds = icsDate(ev.DTSTART.val, ev.DTSTART.params);
      if (!ds || ds.allDay) continue; // Ganztägige Termine blockieren keine Zeitfenster
      const de = ev.DTEND ? icsDate(ev.DTEND.val, ev.DTEND.params) : null;
      let dur = de && !de.allDay ? de.ms - ds.ms : 60 * 60000;
      if (dur < 0) dur = 0;
      const title = unesc(ev.SUMMARY && ev.SUMMARY.val) || 'Termin';
      if (ev.RRULE && !ev['RECURRENCE-ID']) {
        for (const t of occurrences(ds.ms, dur, ev.RRULE.val, fromMs, toMs)) {
          if (ev.exdates.includes(t)) continue;
          if (ev.UID && overridden.has(ev.UID.val + '|' + t)) continue;
          out.push({ s: t, e: t + dur, title });
        }
      } else if (ds.ms + dur >= fromMs && ds.ms <= toMs) {
        out.push({ s: ds.ms, e: ds.ms + dur, title });
      }
    }
    return out.sort((a, b) => a.s - b.s);
  }

  /* Termine eines Tages als Minutenblöcke {s,e,title} */
  function eventsForDay(events, key) {
    const d0 = parseKey(key).getTime();
    const d1 = parseKey(addDays(key, 1)).getTime();
    const out = [];
    for (const ev of events) {
      if (ev.e <= d0 && !(ev.s === ev.e && ev.s === d0)) continue;
      if (ev.s >= d1) continue;
      out.push({
        s: Math.max(0, Math.round((ev.s - d0) / 60000)),
        e: Math.min(1440, Math.round((ev.e - d0) / 60000)),
        title: ev.title
      });
    }
    return out.sort((a, b) => a.s - b.s);
  }

  /* ---------- Planer ---------- */
  function freeSlots(busy, from, we) {
    const sorted = busy.slice().sort((a, b) => a.s - b.s);
    const slots = [];
    let cur = from;
    for (const b of sorted) {
      if (b.e <= cur) continue;
      if (b.s > cur) slots.push([cur, Math.min(b.s, we)]);
      cur = Math.max(cur, b.e);
      if (cur >= we) break;
    }
    if (cur < we) slots.push([cur, we]);
    return slots.filter(([s, e]) => e > s);
  }

  const ENERGY_RANK = { high: 0, routine: 1, low: 2 };

  /* Legt offene Aufgaben in freie Zeitfenster: erst Priorität, dann Fokus-Aufgaben früh am Tag. */
  function placeTasks(tasks, busy, from, we, prioOf) {
    prioOf = prioOf || ((t) => t.prio);
    const order = tasks.map((t, i) => ({ t, i }));
    order.sort((a, b) =>
      prioOf(b.t) - prioOf(a.t) ||
      ENERGY_RANK[a.t.energy] - ENERGY_RANK[b.t.energy] ||
      a.i - b.i);
    let slots = freeSlots(busy, from, we).map(([s, e]) => [ceil5(s), e]);
    const placed = [], overflow = [];
    for (const { t } of order) {
      const k = slots.findIndex(([s, e]) => e - s >= t.dur);
      if (k < 0) { overflow.push(t); continue; }
      const s = slots[k][0];
      placed.push({ t, s, e: s + t.dur });
      slots[k] = [ceil5(s + t.dur), slots[k][1]];
      slots = slots.filter(([a, b]) => b > a);
    }
    placed.sort((a, b) => a.s - b.s);
    return { placed, overflow };
  }

  /* Plan-B: Was heute nicht mehr passt, wandert in die nächsten freien Tage. Gibt Anzahl verschobener Aufgaben zurück. */
  function replan(tasks, startDay, nowMin, getBusy, o) {
    const { ws, we, workdays } = o;
    const prioOf = o.prioOf || ((t) => t.prio);
    const orig = new Map(tasks.map((t) => [t.id, t.day]));
    let day = startDay;
    for (let i = 0; i < 60; i++) {
      const open = tasks.filter((t) => t.day === day && !t.done && t.dur <= we - ws);
      const from = i === 0 && nowMin != null ? Math.min(we, Math.max(ws, ceil5(nowMin))) : ws;
      const r = placeTasks(open, getBusy(day), from, we, prioOf);
      if (!r.overflow.length) break;
      const nd = nextWorkday(day, workdays);
      r.overflow.forEach((t) => { t.day = nd; });
      day = nd;
    }
    return tasks.filter((t) => !t.done && orig.get(t.id) === startDay && t.day !== startDay).length;
  }

  return {
    dkey, parseKey, addDays, isWorkday, nextWorkday, hm, parseHM, ceil5,
    parseICS, eventsForDay, freeSlots, placeTasks, replan
  };
});
