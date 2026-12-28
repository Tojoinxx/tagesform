// Globaler Zustand + Datenzugriff (Firebase oder lokal auf dem Gerät)
import { closeKeyboard } from './viewport.js';
import { useEffect, useState } from 'preact/hooks';
import { addDays, todayKey, uid, lsGet, lsSet, weekStart } from './util.js';
import { daySums } from './nutrition.js';

const listeners = new Set();
export let S = {
  auth: { status: 'loading' }, // loading | out | in
  mode: null, // cloud | local
  profile: null,
  profileLoaded: false,
  ai: null,
  days: {},
  foods: {},
  weeks: {},
  checks: {},
  toast: null,
  sheet: null,
  ask: null,
};

export function setS(patch) {
  const p = typeof patch === 'function' ? patch(S) : patch;
  S = { ...S, ...p };
  listeners.forEach((l) => l());
}

export function useS() {
  const [, force] = useState(0);
  const seen = S;
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    // Zustand hat sich zwischen Rendern und Abonnieren geändert → neu zeichnen
    if (S !== seen) l();
    return () => listeners.delete(l);
  }, []);
  return S;
}

// ---------- Toast & Sheets ----------
let toastTimer;
export function toast(text, kind = 'ok', action = null, sub = null) {
  clearTimeout(toastTimer);
  setS({ toast: { text, kind, id: Date.now(), action, sub } });
  toastTimer = setTimeout(() => setS({ toast: null }), kind === 'add' ? 4000 : action ? 5000 : kind === 'error' ? 4200 : 2400);
}
export const openSheet = (name, props = {}) => setS({ sheet: { name, props, id: Date.now(), swap: !!S.sheet } });
export const closeSheet = () => {
  closeKeyboard();
  if (S.sheet) ghostOut();
  setS({ sheet: null });
};

/** Fenster sanft nach unten ausblenden: eine Kopie gleitet raus, das echte Fenster ist sofort weg (nichts muss warten) */
function ghostOut() {
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = document.querySelector('.sheet-wrap');
    if (!el || el.dataset.closing) return;
    const g = el.cloneNode(true);
    g.querySelectorAll('video, iframe, audio').forEach((x) => x.remove());
    g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    g.classList.add('sheet-wrap--out');
    g.setAttribute('aria-hidden', 'true');
    g.inert = true;
    const top = (el.querySelector('.sheet__body') || {}).scrollTop || 0;
    document.body.appendChild(g);
    const b = g.querySelector('.sheet__body');
    if (b) b.scrollTop = top;
    setTimeout(() => g.remove(), 260);
  } catch (e) {}
}

// ---------- Nachfragen im App-Design (statt Browser-Fenster) ----------
let askDone = null;
/** ask('Löschen?', { ok: 'Löschen', danger: true }) → Promise<boolean> */
export function ask(text, opts = {}) {
  if (askDone) askDone(false);
  return new Promise((res) => {
    askDone = res;
    setS({ ask: { text, ...opts, id: Date.now() } });
  });
}
export function answerAsk(v) {
  const f = askDone;
  askDone = null;
  setS({ ask: null });
  if (f) f(v);
}

// ---------- Backends ----------
let backend = null;
export const getBackend = () => backend;

function localBackend() {
  const KEY = 'tf.local.v1';
  let db = {};
  try {
    db = JSON.parse(lsGet(KEY, '{}')) || {};
  } catch (e) {
    db = {};
  }
  const subs = new Set();
  const save = () => lsSet(KEY, JSON.stringify(db));
  const colOf = (c) =>
    Object.keys(db)
      .filter((k) => k.startsWith(c + '/'))
      .map((k) => ({ id: k.slice(c.length + 1), ...db[k] }));
  const fire = (s) => {
    if (s.type === 'doc') s.cb(db[s.path] ? { ...db[s.path] } : null, { fromCache: false });
    else s.cb(colOf(s.path).filter((d) => !s.since || d.id >= s.since));
  };
  const emit = (path) => subs.forEach((s) => (s.type === 'doc' ? s.path === path : path.startsWith(s.path + '/')) && fire(s));
  return {
    mode: 'local',
    watchDoc(path, cb) {
      const s = { type: 'doc', path, cb };
      subs.add(s);
      setTimeout(() => fire(s), 0);
      return () => subs.delete(s);
    },
    watchCol(path, cb, since) {
      const s = { type: 'col', path, cb, since };
      subs.add(s);
      setTimeout(() => fire(s), 0);
      return () => subs.delete(s);
    },
    async getCol(path, before) {
      return colOf(path).filter((d) => !before || d.id < before);
    },
    set(path, data, merge = true) {
      db[path] = merge ? { ...(db[path] || {}), ...data } : { ...data };
      save();
      emit(path);
    },
    del(path) {
      delete db[path];
      save();
      emit(path);
    },
    wipe() {
      const keys = Object.keys(db).filter((k) => k.startsWith('tf_'));
      keys.forEach((k) => delete db[k]);
      save();
      subs.forEach(fire);
      return keys.length;
    },
    dump: () => db,
  };
}

let unsubs = [];
function stopWatching() {
  unsubs.forEach((u) => {
    try {
      u();
    } catch (e) {}
  });
  unsubs = [];
}

function startWatching() {
  stopWatching();
  const b = backend;
  setS({ profile: null, profileLoaded: false, ai: null, training: null, active: null, activeLoaded: false, days: {}, foods: {}, weeks: {}, checks: {}, oldDays: null });
  _oldP = null;
  const fallback = setTimeout(() => !S.profileLoaded && setS({ profileLoaded: true }), 7000);
  unsubs.push(() => clearTimeout(fallback));
  unsubs.push(
    b.watchDoc('tf_meta/profile', (data, meta) => {
      if (!data && meta && meta.fromCache) return; // auf Server warten
      setS({ profile: data, profileLoaded: true });
    }),
  );
  unsubs.push(b.watchDoc('tf_meta/ai', (data) => setS({ ai: data })));
  unsubs.push(b.watchDoc('tf_meta/training', (data) => setS({ training: data })));
  unsubs.push(
    b.watchDoc('tf_meta/active', (data, meta) => {
      // leerer Zwischenstand aus dem Gerätespeicher → auf den Server warten (sonst sieht ein laufendes Training kurz „weg“ aus)
      if (!data && meta && meta.fromCache) return;
      setS({ active: data && data.sessionId ? data : null, activeLoaded: true });
    }),
  );
  // Fallback: offline o. Ä. – nach 5 s gilt der Stand als geladen
  const actT = setTimeout(() => !S.activeLoaded && setS({ activeLoaded: true }), 5000);
  unsubs.push(() => clearTimeout(actT));
  unsubs.push(
    b.watchCol('tf_foods', (list) => {
      const foods = {};
      list.forEach((f) => (foods[f.id] = f));
      setS({ foods });
    }),
  );
  unsubs.push(
    b.watchCol(
      'tf_days',
      (list) => {
        const days = { ...(S.oldDays || {}) };
        list.forEach((d) => (days[d.id] = d));
        setS({ days });
      },
      DAYS_SINCE(),
    ),
  );
  unsubs.push(
    b.watchCol('tf_checks', (list) => {
      const checks = {};
      list.forEach((c) => (checks[c.id] = c));
      setS({ checks });
    }),
  );
  unsubs.push(
    b.watchCol('tf_expics', (list) => {
      const exPics = {};
      list.forEach((x) => x.img && (exPics[x.id] = x));
      setS({ exPics });
    }),
  );
  unsubs.push(
    b.watchCol('tf_weeks', (list) => {
      const weeks = {};
      list.forEach((w) => (weeks[w.id] = w));
      setS({ weeks });
    }),
  );
}

export async function boot() {
  const cfg = window.TAGESFORM_CONFIG;
  const mode = lsGet('tf.mode') || (cfg && cfg.apiKey ? 'cloud' : 'local');
  if (mode === 'local') return useLocal(false);
  try {
    const fb = await import('./firebase.js');
    fb.init(cfg);
    fb.onAuth((user) => {
      if (user) {
        backend = fb.cloudBackend(user.uid, (err) => toast(fb.errText(err), 'error'));
        setS({ mode: 'cloud', auth: { status: 'in', user: { uid: user.uid, email: user.email } } });
        startWatching();
      } else {
        stopWatching();
        backend = null;
        setS({ mode: 'cloud', auth: { status: 'out' }, profile: null, profileLoaded: false });
      }
    });
  } catch (e) {
    console.error(e);
    setS({ mode: 'cloud', auth: { status: 'out', error: 'Firebase konnte nicht geladen werden. Bist du online?' } });
  }
}

export function useLocal(remember = true) {
  if (remember) lsSet('tf.mode', 'local');
  backend = localBackend();
  setS({ mode: 'local', auth: { status: 'in', user: { uid: 'local', email: null } } });
  startWatching();
}

export async function leaveLocal() {
  lsSet('tf.mode', null);
  location.reload();
}

export async function logout() {
  if (S.mode === 'local') return leaveLocal();
  const fb = await import('./firebase.js');
  await fb.logout();
}

/** Alle eigenen Tagesform-Daten löschen – im Konto und auf diesem Gerät */
export async function wipeAll({ account = false, onStep } = {}) {
  const uid = (S.auth.user && S.auth.user.uid) || 'local';
  const { idbClearUser } = await import('./localpics.js');
  await idbClearUser(uid);
  if (S.mode === 'local') {
    backend.wipe();
    return { n: 0, account: false };
  }
  const fb = await import('./firebase.js');
  const n = await fb.wipeMine(onStep);
  let acc = false;
  if (account) {
    if (await fb.usedElsewhere()) acc = 'elsewhere';
    else {
      await fb.deleteAccount();
      acc = true;
    }
  }
  return { n, account: acc };
}

// ---------- Schreiben ----------
export const saveProfile = (data) => backend.set('tf_meta/profile', { ...data, updatedAt: Date.now() });
export const saveAi = (data) => backend.set('tf_meta/ai', { ...data, updatedAt: Date.now() });
// Während der Winterpause liefert setupOf() eine Pausen-Version des Plans (winter: true). Wird die gespeichert,
// landen Häufigkeit, Aufteilung und Gym-Tage bei der Pause – der Saisonplan darunter bleibt unangetastet.
const OFF_KEYS = ['perWeek', 'split', 'gymDays', 'planType', 'freqMy'];
const SEASON_KEYS = ['handballDays', 'gameDay', 'season'];
function splitWinter(data) {
  const { winter, ...setup } = data.setup;
  const base = (S.training && S.training.setup) || {};
  const offseason = { ...((S.training && S.training.offseason) || {}) };
  OFF_KEYS.forEach((k) => (offseason[k] = setup[k] ?? null));
  [...OFF_KEYS, ...SEASON_KEYS].forEach((k) => (k in base ? (setup[k] = base[k]) : delete setup[k]));
  return { ...data, setup, offseason };
}
export const saveTraining = (data) => backend.set('tf_meta/training', { ...(data.setup && data.setup.winter ? splitWinter(data) : data), updatedAt: Date.now() });
export function saveActive(data) {
  setS({ active: data });
  backend.set('tf_meta/active', { ...data, updatedAt: Date.now() }, false);
}
export function clearActive() {
  setS({ active: null });
  backend.del('tf_meta/active');
}
export const saveWeek = (id, data) => backend.set('tf_weeks/' + id, { ...data, updatedAt: Date.now() });

export const getDay = (k) => S.days[k] || { entries: [] };

export function patchDay(k, patch) {
  const cur = getDay(k);
  const next = typeof patch === 'function' ? patch(cur) : patch;
  // sofort lokal anzeigen, dann speichern
  setS({ days: { ...S.days, [k]: { ...cur, ...next, id: k } } });
  const { id, ...data } = { ...cur, ...next };
  backend.set('tf_days/' + k, { ...data, updatedAt: Date.now() });
}

export function addEntries(k, entries) {
  const list = entries.map((e) => ({ ...e, id: e.id || uid() }));
  patchDay(k, (d) => ({ entries: [...(d.entries || []), ...list] }));
  return list;
}
/** Gut sichtbare Bestätigung nach dem Eintragen – mit „Rückgängig“ */
export function addedToast(k, list, title, meal) {
  const kcal = list.reduce((a, e) => a + (+e.kcal || 0), 0);
  toast(`✓ ${title}`, 'add', { label: 'Rückgängig', fn: () => patchDay(k, (d) => ({ entries: (d.entries || []).filter((e) => !list.some((x) => x.id === e.id)) })) }, `${Math.round(kcal)} kcal · ${meal}`);
}
export function updateEntry(k, id, patch) {
  patchDay(k, (d) => ({ entries: (d.entries || []).map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
}
export function removeEntry(k, id) {
  const gone = (getDay(k).entries || []).find((e) => e.id === id);
  patchDay(k, (d) => ({ entries: (d.entries || []).filter((e) => e.id !== id) }));
  return gone;
}
/** Löschen mit „Rückgängig“ im Hinweis */
export function removeEntryUndo(k, id) {
  const gone = removeEntry(k, id);
  if (!gone) return;
  toast(`${gone.name || 'Eintrag'} gelöscht`, 'ok', { label: 'Rückgängig', fn: () => addEntries(k, [gone]) });
}

/** Lebensmittel merken (für „Zuletzt“, eigene Produkte, Meine Portionen) */
export function rememberFood(food, grams) {
  if (!food) return null;
  const id = String(food.id || 'custom:' + uid()).replace(/\//g, '_');
  const prev = S.foods[id] || {};
  const doc = {
    name: food.name,
    brand: food.brand || '',
    barcode: food.barcode || prev.barcode || null,
    per100: food.per100,
    portions: prev.portions || food.portions || [],
    myPortions: prev.myPortions || [],
    unit: food.unit || 'g',
    fv: !!food.fv,
    source: food.source || prev.source || 'custom',
    uses: (prev.uses || 0) + (grams ? 1 : 0),
    lastUsed: grams ? Date.now() : prev.lastUsed || Date.now(),
    lastGrams: grams ? Math.round(grams) : prev.lastGrams || null,
    fav: !!prev.fav,
  };
  setS({ foods: { ...S.foods, [id]: { ...doc, id } } });
  backend.set('tf_foods/' + id, doc);
  return { ...doc, id };
}

/** Favorit an/aus (⭐ oben in der Liste beim Hinzufügen) */
export function toggleFav(food, grams) {
  const f = rememberFood(food, 0);
  const fav = !f.fav;
  const lg = f.lastGrams || (grams ? Math.round(grams) : null) || (f.portions && f.portions[0] ? f.portions[0].g : 100);
  setS({ foods: { ...S.foods, [f.id]: { ...f, fav, lastGrams: lg } } });
  backend.set('tf_foods/' + f.id, { fav, lastGrams: lg });
  return fav;
}
export const favFoods = () =>
  Object.values(S.foods)
    .filter((f) => f.fav)
    .sort((a, b) => (b.uses || 0) - (a.uses || 0));

export function saveMyPortion(food, label, g) {
  const f = rememberFood(food, 0);
  const myPortions = [...(f.myPortions || []).filter((p) => p.label !== label), { label, g: Math.round(g) }];
  setS({ foods: { ...S.foods, [f.id]: { ...f, myPortions } } });
  backend.set('tf_foods/' + f.id, { myPortions });
}

export function deleteFood(id) {
  const foods = { ...S.foods };
  delete foods[id];
  setS({ foods });
  backend.del('tf_foods/' + id);
}

// ---------- Abfragen ----------
export const daysOfWeek = (startKey) => Array.from({ length: 7 }, (_, i) => addDays(startKey, i));

export function recentFoods(limit = 30) {
  return Object.values(S.foods)
    .filter((f) => f.uses > 0)
    .sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))
    .slice(0, limit);
}
/**
 * Was du regelmäßig isst/trinkst – passend zur Mahlzeit: Einträge der letzten 60 Tage,
 * dieselbe Mahlzeit zählt viermal so stark wie andere, ältere Tage zählen weniger (Halbwertszeit 3 Wochen).
 * Nur Lebensmittel, die mindestens 2× eingetragen wurden und schon mal bei dieser Mahlzeit dabei waren.
 */
export function oftenFoods(meal, limit = 8) {
  const now = Date.now();
  const score = {};
  const cnt = {};
  const inMeal = {};
  for (const k of Object.keys(S.days)) {
    const age = (now - new Date(k + 'T12:00:00').getTime()) / 864e5;
    if (age > 60 || age < -1) continue;
    const decay = Math.pow(0.5, Math.max(0, age) / 21);
    for (const e of (S.days[k] && S.days[k].entries) || []) {
      if (!e.foodId || !S.foods[e.foodId]) continue;
      cnt[e.foodId] = (cnt[e.foodId] || 0) + 1;
      if (e.meal === meal) inMeal[e.foodId] = (inMeal[e.foodId] || 0) + 1;
      score[e.foodId] = (score[e.foodId] || 0) + (e.meal === meal ? 1 : 0.25) * decay;
    }
  }
  return Object.keys(score)
    .filter((id) => cnt[id] >= 2 && inMeal[id] >= 1)
    .sort((a, b) => score[b] - score[a])
    .slice(0, limit)
    .map((id) => S.foods[id]);
}
export function frequentFoods(limit = 25) {
  return Object.values(S.foods)
    .filter((f) => f.uses > 0)
    .sort((a, b) => (b.uses || 0) - (a.uses || 0))
    .slice(0, limit);
}

export function lastNDaysSums(n = 7, endKey = todayKey()) {
  return Array.from({ length: n }, (_, i) => {
    const k = addDays(endKey, -i);
    return { key: k, ...daySums(S.days[k]) };
  });
}

export const currentWeekStart = () => weekStart(todayKey());

// Tage älter als 120 Tage werden nicht live beobachtet (Tempo) – bei Bedarf einmal nachladen
const DAYS_SINCE = () => addDays(todayKey(), -120);
let _oldP = null;
export function loadAllDays() {
  if (S.oldDays) return Promise.resolve(S.days);
  if (!backend || !backend.getCol) return Promise.resolve(S.days);
  if (!_oldP)
    _oldP = backend
      .getCol('tf_days', DAYS_SINCE())
      .then((list) => {
        const old = {};
        list.forEach((d) => (old[d.id] = d));
        setS({ oldDays: old, days: { ...old, ...S.days } });
        return S.days;
      })
      .catch(() => ((_oldP = null), S.days));
  return _oldP;
}
export async function exportAll() {
  await loadAllDays();
  return { exportedAt: new Date().toISOString(), profile: S.profile, training: S.training, foods: S.foods, days: S.days, weeks: S.weeks, formchecks: S.checks };
}

/** Sicherung (JSON aus „Meine Daten herunterladen“) wieder einspielen. Vorhandenes wird pro Tag/Produkt ergänzt bzw. überschrieben. */
export function importAll(data) {
  if (!data || typeof data !== 'object' || !(data.days || data.profile)) throw new Error('Das ist keine Tagesform-Sicherung.');
  const strip = ({ id, ...rest }) => rest;
  let n = 0;
  if (data.profile) backend.set('tf_meta/profile', { ...strip(data.profile), onboarded: true, updatedAt: Date.now() }), n++;
  if (data.training) backend.set('tf_meta/training', { ...strip(data.training), updatedAt: Date.now() }), n++;
  for (const [col, obj] of [['tf_days', data.days], ['tf_foods', data.foods], ['tf_weeks', data.weeks]]) {
    for (const [id, d] of Object.entries(obj || {})) {
      if (!d || typeof d !== 'object' || !/^[\w:.-]+$/.test(id)) continue;
      backend.set(col + '/' + id, strip(d), false);
      n++;
    }
  }
  _oldP = null;
  setS({ oldDays: null });
  return n;
}

/** Eigenes Foto für eine Übung (z. B. das Gerät im eigenen Studio) – ersetzt das Standardbild */
export function saveExPic(exId, img) {
  const doc = { img, at: Date.now() };
  setS({ exPics: { ...(S.exPics || {}), [exId]: { id: exId, ...doc } } });
  return backend.set('tf_expics/' + exId, doc);
}
export function delExPic(exId) {
  const n = { ...(S.exPics || {}) };
  delete n[exId];
  setS({ exPics: n });
  return backend.del('tf_expics/' + exId);
}
