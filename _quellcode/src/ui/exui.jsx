import { useState, useEffect } from 'preact/hooks';
import { useS, S, openSheet, closeSheet, saveActive, saveTraining, toast, saveExPic, delExPic, ask } from '../lib/store.js';
import { guideOf, imgOf } from '../lib/exguide.js';
import { EXERCISES, SESSIONS } from '../lib/exercises.js';
import { buildSession, swapOptions, itemFor, setupOf, planIds, isCustom, mgOf, sessionOf, prefsOf, exOf, sportExtras, sportOf, isAvailable, isExcluded, excludedMap, equipList, equipLabel, defaultReps, MUSCLE_LABEL, soreOf } from '../lib/training.js';
import { ExHistory } from './progress.jsx';
import { BodyMap, musclesOf } from './bodymap.jsx';
import { getDay } from '../lib/store.js';
import { todayKey, n1, uid, norm, fuzzyIn, downscaleImage } from '../lib/util.js';
import { Sheet, Chip } from './common.jsx';
import { Repeat, ChevronLeft, Play, CalendarDays, Clock, MapPin, TriangleAlert, ExternalLink, Lightbulb, Check, Gauge, Search, Plus, X, ArrowUp, ArrowDown, SlidersHorizontal, Ban, RotateCcw, StickyNote, Camera, ImageOff } from 'lucide-preact';
import { nav } from './router.js';

export function startWorkout(sessionId, items, opts = {}) {
  // Läuft schon ein Training? Nicht einfach überschreiben.
  if (!opts.force) {
    if (!S.activeLoaded) {
      toast('Einen Moment – prüfe, ob schon ein Training läuft …');
      setTimeout(() => startWorkout(sessionId, items, opts), 1200);
      return;
    }
    if (S.active) {
      if (S.active.sessionId === sessionId) return nav('/workout');
      openSheet('activeconflict', { sessionId });
      return;
    }
  }
  const f = getDay(todayKey()).form;
  // Vor dem Training: kurze Tagesform-Abfrage (einmal pro Tag)
  if (!opts.skipCheck && prefsOf().wellness && !(f && f.at)) {
    openSheet('wellness', { sessionId });
    return;
  }
  const s = buildSession(sessionId);
  // Nach längerer Pause: Zyklus beginnt wieder bei Woche 1
  if (s.comeback && s.comeback.restartCycle && s.comeback.step === 0) saveTraining({ setup: { ...setupOf(), cycleStart: todayKey() } });
  saveActive({ id: uid(), sessionId, name: s.name, focus: s.focus, startedAt: Date.now(), dayKey: todayKey(), items: items || s.items, mode: s.mode, modeLabel: s.modeLabel, notes: s.notes, cycle: s.cycle.n, deload: !!s.cycle.deload, comeback: s.comeback });
  nav('/workout');
}

/** Es läuft schon ein Training: weitermachen oder bewusst neu starten */
export function ActiveConflictSheet({ sessionId }) {
  const s = useS();
  const a = s.active;
  if (!a) return null;
  const done = (a.items || []).reduce((n, it) => n + (it.sets || []).filter((x) => x.done).length, 0);
  const t = new Date(a.startedAt);
  const next = (sessionOf(sessionId) || {}).name || 'neues Training';
  return (
    <Sheet title="Training läuft schon">
      <p>
        <b>{a.name}</b> läuft seit {String(t.getHours()).padStart(2, '0')}:{String(t.getMinutes()).padStart(2, '0')} Uhr{done ? ` – ${done} ${done === 1 ? 'Satz' : 'Sätze'} erledigt` : ''}.
      </p>
      <button
        class="btn btn--primary btn--block btn--lg"
        onClick={() => {
          closeSheet();
          nav('/workout');
        }}
      >
        Weiter trainieren
      </button>
      <button
        class="btn btn--block"
        style={{ marginTop: '10px' }}
        onClick={() => {
          closeSheet();
          nav('/workout');
          toast('Beende das laufende Training mit „Beenden“ – danach kannst du das nächste starten.');
        }}
      >
        Erst beenden & speichern
      </button>
      <button
        class="btn--link small center"
        style={{ display: 'block', margin: '14px auto 0', color: '#e5484d' }}
        onClick={async () => {
          if (!done || (await ask(`${done} erledigte Sätze gehen verloren.`, { title: 'Laufendes Training verwerfen?', ok: 'Verwerfen', danger: true }))) {
            closeSheet();
            startWorkout(sessionId, null, { force: true });
          }
        }}
      >
        Verwerfen und „{next}“ neu starten
      </button>
    </Sheet>
  );
}

/** Bewegung als Animation: Start- und Endposition blenden ineinander */
export function ExAnim({ id, size = 'md', play = true }) {
  const own = S.exPics && S.exPics[id];
  if (own)
    return (
      <div class={`exanim exanim--${size} exanim--own`} aria-hidden="true">
        <img src={own.img} alt="" decoding="async" />
      </div>
    );
  return (
    <div class={`exanim exanim--${size}${play ? ' exanim--play' : ''}`} aria-hidden="true">
      <img src={imgOf(id, 0)} alt="" loading="lazy" decoding="async" />
      <img src={imgOf(id, 1)} alt="" loading="lazy" decoding="async" />
    </div>
  );
}

export const setsText = (it) => {
  const n = it.sets.length;
  const r = it.target.reps;
  const w = it.target.w;
  return `${n} Sätze × ${r}${it.unit === 'Sek.' ? ' Sek.' : ''}${w ? ` · ${n1(w)} kg` : ''}`;
};

/** Karte im MCI-Stil: Bild links, Muskelgruppe, Name, Sätze, Tauschen rechts */
export function ExCard({ it, onSwap, highlight, compact }) {
  const g = guideOf(it.exId);
  return (
    <div class={'excard' + (highlight ? ' excard--hl' : '') + (compact ? ' excard--c' : '')}>
      <button class="excard__main" onClick={() => openSheet('exercise', { exId: it.exId, item: it })} aria-label={`${it.name} – Ausführung ansehen`}>
        <ExAnim id={it.exId} size={compact ? 'xs' : 'sm'} />
        <span class="excard__txt">
          <span class="excard__group">{g.group}</span>
          <b class="excard__name">{it.name}</b>
          <span class="excard__sets">{setsText(it)}</span>
          {it.adaptedFrom && !it.adaptedFrom.quiet && <span class="excard__adapt">statt {it.adaptedFrom.name} – {it.adaptedFrom.why}</span>}
          {(it.ss || it.reset || it.focus || it.plyo) && (
            <span class="excard__tags">
              {it.ss && <span class="tag tag--ss">Supersatz {it.ss}{it.ssPos}</span>}
              {it.plyo && <span class="tag tag--muted">Schnellkraft</span>}
              {it.focus && <span class="tag">Schwerpunkt</span>}
              {it.reset && <span class="tag tag--warn">Reset −10 %</span>}
            </span>
          )}
        </span>
      </button>
      {onSwap && (
        <button class="excard__swap" onClick={onSwap} aria-label={`${it.name} tauschen`}>
          <Repeat size={20} />
        </button>
      )}
    </div>
  );
}

/** Detailansicht einer Übung */
/** Eigene Notiz pro Übung (z. B. „Sitz Stufe 4, Polster Loch 3“) – wird im Training angezeigt */
export function ExNote({ exId, compact }) {
  useS();
  const cur = (S.training && S.training.exNotes && S.training.exNotes[exId]) || '';
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(cur);
  const save = () => {
    const t = v.trim().slice(0, 300);
    saveTraining({ exNotes: { ...((S.training && S.training.exNotes) || {}), [exId]: t || null } });
    setEdit(false);
  };
  if (edit)
    return (
      <div class="exnote exnote--edit">
        <textarea class="input" rows={2} value={v} maxLength={300} placeholder="z. B. Sitz Stufe 4, Rückenpolster Loch 3, Griff breit" onInput={(e) => setV(e.currentTarget.value)} aria-label="Notiz zur Übung" autoFocus />
        <div class="row">
          <button class="btn btn--sm" onClick={() => (setV(cur), setEdit(false))}>
            Abbrechen
          </button>
          <button class="btn btn--sm btn--primary" onClick={save}>
            Notiz speichern
          </button>
        </div>
      </div>
    );
  if (!cur)
    return (
      <button class={'btn--link small exnote__add' + (compact ? ' exnote__add--c' : '')} onClick={() => (setV(''), setEdit(true))}>
        <StickyNote size={14} /> Notiz{compact ? '' : ' (z. B. Geräte-Einstellung)'}
      </button>
    );
  return (
    <button class="exnote" onClick={() => (setV(cur), setEdit(true))} aria-label={`Notiz: ${cur} – bearbeiten`}>
      <StickyNote size={15} />
      <span>{cur}</span>
    </button>
  );
}

/** Eigenes Foto vom Gerät im Studio aufnehmen – ersetzt das Standardbild überall in der App */
export function ExPhotoBar({ exId }) {
  useS();
  const own = S.exPics && S.exPics[exId];
  const [busy, setBusy] = useState(false);
  const onFile = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const { dataUrl } = await downscaleImage(f, 720, 0.74);
      await saveExPic(exId, dataUrl);
      toast('Foto gespeichert – so erkennst du dein Gerät sofort');
    } catch (err) {
      toast('Foto konnte nicht gespeichert werden');
    }
    setBusy(false);
  };
  return (
    <div class="exphoto">
      <label class={'btn btn--sm exphoto__btn' + (busy ? ' is-busy' : '')}>
        <Camera size={16} /> {busy ? 'Speichere …' : own ? 'Foto ändern' : 'Foto von deinem Gerät'}
        <input type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
      </label>
      {own ? (
        <button class="btn--link small muted" onClick={() => (delExPic(exId), toast('Wieder das Standardbild'))}>
          <ImageOff size={14} /> Standardbild
        </button>
      ) : (
        <span class="small muted">z. B. das Technogym-Gerät in deinem Studio</span>
      )}
    </div>
  );
}

export function ExerciseSheet({ exId, item }) {
  useS();
  const ex = EXERCISES[exId];
  const g = guideOf(exId);
  return (
    <Sheet title="Übung" tall>
      <ExAnim id={exId} size="lg" />
      <ExPhotoBar exId={exId} />
      {g.imageNote && !(S.exPics && S.exPics[exId]) && <p class="small muted">{g.imageNote}</p>}
      <div class="exdetail__head">
        <span class="excard__group">{g.group}</span>
        <h2>{ex.name}</h2>
        <div class="chips chips--wrap">
          {g.muscles.map((m) => (
            <span class="tag">{m}</span>
          ))}
          <span class="tag tag--muted">{ex.equip}</span>
          <span class="tag tag--muted">
            {exOf(exId).reps[0]}–{exOf(exId).reps[1]} {ex.unit}
          </span>
        </div>
        <div class="row row--wrap">
          <button class="btn btn--sm" onClick={() => openSheet('exopts', { exId })}>
            <SlidersHorizontal size={15} /> Sätze, Wdh. &amp; Gewicht
          </button>
          <button
            class={'btn btn--sm' + (isExcluded(exId) ? ' btn--warn' : '')}
            onClick={() => {
              const ex2 = isExcluded(exId);
              saveTraining({ excluded: { ...excludedMap(), [exId]: ex2 ? null : true } });
              toast(ex2 ? `${ex.name} wird wieder vorgeschlagen` : `${ex.name} wird nicht mehr vorgeschlagen – die App nimmt eine Alternative`);
            }}
          >
            {isExcluded(exId) ? (
              <>
                <RotateCcw size={15} /> Wieder vorschlagen
              </>
            ) : (
              <>
                <Ban size={15} /> Nicht mehr vorschlagen
              </>
            )}
          </button>
        </div>
        {!isAvailable(exId) && <p class="small muted">Hinweis: Passt nicht zu deiner Ausstattung ({equipLabel()}).</p>}
        <ExNote exId={exId} />
      </div>
      {(() => {
        const mm = musclesOf([exId], mgOf);
        if (!mm.primary.length) return null;
        return (
          <section class="card bmcard">
            <h3 class="h3row">Trainierte Muskeln</h3>
            <BodyMap sex={S.profile && S.profile.sex === 'w' ? 'w' : 'm'} primary={mm.primary} secondary={mm.secondary} pulse={mm.primary} size="sm" />
            <div class="bmlegend">
              <span>
                <i style={{ background: 'var(--accent)' }} />
                Hauptmuskel: {mm.primary.map((m) => MUSCLE_LABEL[m]).join(', ')}
              </span>
              {mm.secondary.length > 0 && (
                <span>
                  <i style={{ background: 'color-mix(in srgb, var(--accent) 38%, var(--line))' }} />
                  hilft mit: {mm.secondary.map((m) => MUSCLE_LABEL[m]).join(', ')}
                </span>
              )}
            </div>
          </section>
        );
      })()}
      <ExHistory exId={exId} />
      <section class="card exsteps">
        <h3>So geht’s</h3>
        <ol>
          {g.steps.map((s, i) => (
            <li>
              <span class="exsteps__n">{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </section>
      {g.mistakes.length > 0 && (
        <section class="card exmist">
          <h3>
            <TriangleAlert size={17} /> Achte darauf
          </h3>
          <ul>
            {g.mistakes.map((m) => (
              <li>{m}</li>
            ))}
          </ul>
        </section>
      )}
      {ex.cue && (
        <div class="notice notice--ok small">
          <Lightbulb size={16} />
          <span>{ex.cue}</span>
        </div>
      )}
      <a class="btn btn--block" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(ex.name + ' richtige Ausführung')}`} target="_blank" rel="noopener">
        Video ansehen <ExternalLink size={15} />
      </a>
      <p class="small muted center">Bilder: free-exercise-db (Public Domain)</p>
    </Sheet>
  );
}

const MODE_LABEL = { normal: 'Normal', light: 'Leicht', push: 'Top-Form', deload: 'Deload', comeback: 'Wiedereinstieg' };
/** Geschätzte Dauer: Satzzeit + deine Pausen (Supersatz: Pause erst nach der 2. Übung) + Aufwärmen */
export const estMinutes = (items) => {
  const pf = prefsOf();
  let t = 5 + (items.some((it) => it.main) ? 3 : 0);
  items.forEach((it) => {
    const n = it.sets.length;
    const rest = (it.plyo ? Math.max(90, pf.restOther) : it.main ? pf.restMain : pf.restOther) / 60;
    t += n * (it.unit === 'Sek.' ? 0.8 : 1) + (it.ss && it.ssPos === 1 ? 0.3 * n : n * rest);
  });
  return Math.max(10, Math.round(t / 5) * 5);
};

/** Einheit ansehen (wie bei MCI): Pills oben, Übungskarten, Starten unten */
const CATS = [
  ['alle', 'Alle'],
  ['brust', 'Brust'],
  ['ruecken', 'Rücken'],
  ['schulter', 'Schultern'],
  ['arme', 'Arme'],
  ['beine', 'Beine'],
  ['po', 'Po'],
  ['rumpf', 'Bauch'],
];
const EQ = [
  ['alle', 'Alle Geräte'],
  ['maschine', 'Maschinen'],
  ['kabel', 'Kabelzug'],
  ['hantel', 'Hanteln'],
  ['kg', 'Körpergewicht'],
];
const eqOf = (e) => (e.equip === 'Maschine' ? 'maschine' : e.equip === 'Kabel' ? 'kabel' : /Langhantel|Kurzhantel|SZ|Kettlebell/.test(e.equip) && !/Körpergewicht/.test(e.equip) ? 'hantel' : 'kg');
const catOf = (id) => {
  const pri = mgOf(id).split('|')[0].split(',')[0];
  if (pri === 'bizeps' || pri === 'trizeps') return 'arme';
  if (['quad', 'beinbeuger', 'waden', 'adduktoren'].includes(pri)) return 'beine';
  if (pri === 'nacken') return 'schulter';
  return pri;
};

/** Suchindex einmal bauen (Name, Gruppe, Muskeln, Gerät, Aliase + Kategorie) statt bei jedem Tastendruck */
let _pickIdx = null;
let _pickSorted = [];
const pickIndex = () => {
  if (_pickIdx) return _pickIdx;
  _pickIdx = {};
  for (const e of Object.values(EXERCISES)) {
    const g = guideOf(e.id);
    _pickIdx[e.id] = { hay: norm(`${e.name} ${g.group} ${(g.muscles || []).join(' ')} ${e.equip} ${e.aliases || ''}`), cat: catOf(e.id), group: g.group };
  }
  // Reihenfolge einmal festlegen: nach Muskelgruppe, dann alphabetisch
  const coll = new Intl.Collator('de');
  const rank = (id) => {
    const r = CATS.findIndex((c) => c[0] === _pickIdx[id].cat);
    return r < 0 ? 99 : r;
  };
  _pickSorted = Object.values(EXERCISES).sort((a, b) => rank(a.id) - rank(b.id) || coll.compare(a.name, b.name));
  return _pickIdx;
};

function PickRow({ e, onPick }) {
  return (
    <li class="frow frow--pick">
      <button
        class="frow__main pickrow"
        onClick={() => {
          onPick && onPick(e.id);
          closeSheet();
        }}
      >
        <ExAnim id={e.id} size="pick" play={false} />
        <span class="frow__name">
          <span class="pickrow__grp">{pickIndex()[e.id].group}</span>
          <b>{e.name}</b>
          <small class="muted">
            {e.equip}
            {S.exPics && S.exPics[e.id] ? ' · 📷 dein Foto' : ''}
            {isExcluded(e.id) ? ' · ausgeschlossen' : ''}
          </small>
        </span>
      </button>
    </li>
  );
}

/** Übung suchen & auswählen (ganze Bibliothek, Filter nach Muskelgruppe) */
export function ExercisePicker({ title = 'Übung auswählen', exclude = [], suggest = [], onPick }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('alle');
  const [eq, setEq] = useState('alle');
  const restricted = !!equipList();
  const [onlyAvail, setOnlyAvail] = useState(true);
  const idx = pickIndex();
  const all = _pickSorted.filter((e) => !exclude.includes(e.id) && (!restricted || !onlyAvail || isAvailable(e.id)));
  const qn = norm(q);
  const terms = qn.split(' ').filter(Boolean);
  const inCat = (e) => (cat === 'alle' || idx[e.id].cat === cat) && (eq === 'alle' || eqOf(e) === eq);
  const has = (e, t) => idx[e.id].hay.includes(t);
  // 1. alle Wörter genau  2. mit Tippfehlern („leiegnd“)  3. die meisten Wörter
  let list = all.filter((e) => inCat(e) && terms.every((t) => has(e, t)));
  let near = false;
  if (!list.length && terms.length) {
    list = all.filter((e) => inCat(e) && terms.every((t) => has(e, t) || fuzzyIn(idx[e.id].hay, t)));
    if (!list.length) {
      const sc = (e) => terms.filter((t) => has(e, t) || fuzzyIn(idx[e.id].hay, t)).length;
      const best = Math.max(0, ...all.filter(inCat).map(sc));
      list = best ? all.filter((e) => inCat(e) && sc(e) === best) : [];
      near = list.length > 0;
    }
  }
  // Erst die ersten Treffer zeigen, den Rest einen Moment später – Tippen & Öffnen bleiben flüssig
  const [shown, setShown] = useState(25);
  useEffect(() => setShown(25), [qn, cat, eq, onlyAvail]);
  useEffect(() => {
    if (shown >= list.length) return;
    const t = setTimeout(() => setShown((n) => n + 30), 30);
    return () => clearTimeout(t);
  }, [shown, list.length]);
  const sugg = !qn && cat === 'alle' && eq === 'alle' ? suggest.filter((id) => EXERCISES[id] && !exclude.includes(id) && (!restricted || !onlyAvail || isAvailable(id))).map((id) => EXERCISES[id]) : [];
  return (
    <Sheet title={title} tall>
      <div class="search">
        <Search size={18} class="muted" />
        <input class="search__in" type="search" placeholder="Übung suchen, z. B. Butterfly, Bizeps, Kabel …" value={q} onInput={(e) => setQ(e.currentTarget.value)} autoComplete="off" />
      </div>
      <div class="chips chips--scroll">
        {CATS.map(([id, l]) => (
          <Chip small active={cat === id} onClick={() => setCat(id)}>
            {l}
          </Chip>
        ))}
      </div>
      <div class="chips chips--scroll pick__eq">
        {EQ.map(([id, l]) => (
          <Chip small active={eq === id} onClick={() => setEq(id)}>
            {l}
          </Chip>
        ))}
      </div>
      {restricted && (
        <label class="toggle toggle--sm">
          <span>
            <b>Nur mit deiner Ausstattung</b>
            <small class="muted">{equipLabel()}</small>
          </span>
          <input type="checkbox" checked={onlyAvail} onChange={(e) => setOnlyAvail(e.currentTarget.checked)} />
        </label>
      )}
      {sugg.length > 0 && (
        <>
          <h4 class="sect">Passende Alternativen</h4>
          <ul class="flist">
            {sugg.map((e) => (
              <PickRow key={'s' + e.id} e={e} onPick={onPick} />
            ))}
          </ul>
        </>
      )}
      {terms.length > 0 &&
        (() => {
          const inPlan = exclude.filter((id) => EXERCISES[id] && terms.every((t) => idx[id].hay.includes(t) || fuzzyIn(idx[id].hay, t))).map((id) => EXERCISES[id].name);
          return inPlan.length ? <p class="small pick__inplan">✓ Schon in dieser Einheit: {inPlan.join(', ')}</p> : null;
        })()}
      <h4 class="sect">{near ? `Nichts Genaues – ähnliche Übungen (${list.length})` : qn || cat !== 'alle' || eq !== 'alle' ? `${list.length} Treffer` : `Alle Übungen (${list.length})`}</h4>
      <ul class="flist">
        {list.slice(0, shown).map((e) => (
          <PickRow key={e.id} e={e} onPick={onPick} />
        ))}
      </ul>
      {!list.length && <p class="small muted center">Nichts gefunden – versuch einen anderen Begriff.</p>}
    </Sheet>
  );
}

/** Einheit ansehen & dauerhaft anpassen (wie bei MCI): Pills oben, Übungskarten, Starten unten */
export function SessionPage({ query }) {
  useS();
  const sessionId = (query && query.s) || 'OKA';
  const setup = setupOf();
  const base = buildSession(sessionId, setup, getDay(todayKey()).form);
  const items = base.items;
  const tpl = sessionOf(sessionId);
  const ids = planIds(sessionId, setup);
  const custom = isCustom(sessionId);

  const saveIds = (next) => saveTraining({ custom: { ...((S.training && S.training.custom) || {}), [sessionId]: next } });
  const idxOf = (it) => ids.indexOf(it.adaptedFrom ? it.adaptedFrom.id : it.exId);
  const swap = (it) =>
    openSheet('pick', {
      title: `${it.name} tauschen`,
      exclude: it.adaptedFrom && it.adaptedFrom.pref ? [...ids.filter((x) => x !== it.adaptedFrom.id), it.exId] : ids,
      suggest: [...(it.adaptedFrom && it.adaptedFrom.pref ? [it.adaptedFrom.id] : []), ...swapOptions(it.adaptedFrom ? it.adaptedFrom.id : it.exId, ids).map((e) => e.id)],
      onPick: (id) => {
        const i = idxOf(it);
        const next = ids.slice();
        if (i >= 0) next[i] = id;
        else next.push(id);
        saveIds(next);
        // Bewusst gewählt → gelerntes Ersatzgerät nicht mehr automatisch einsetzen
        if (it.adaptedFrom && it.adaptedFrom.pref) saveTraining({ prefOff: { ...((S.training && S.training.prefOff) || {}), [it.adaptedFrom.id]: todayKey() } });
        toast('Im Plan gespeichert');
      },
    });
  const remove = (it) => {
    const i = idxOf(it);
    if (i < 0) return;
    saveIds(ids.filter((_, j) => j !== i));
    toast(`${it.name} entfernt`);
  };
  const extras = sportExtras(setup).filter((x) => !ids.includes(x));
  const add = () =>
    openSheet('pick', {
      title: 'Übung hinzufügen',
      exclude: ids,
      suggest: extras,
      onPick: (id) => {
        saveIds([...ids, id]);
        toast('Hinzugefügt');
      },
    });
  const move = (it, dir) => {
    const i = idxOf(it);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const next = ids.slice();
    [next[i], next[j]] = [next[j], next[i]];
    saveIds(next);
  };

  return (
    <div class="page session">
      <header class="sesshead">
        <button class="iconbtn" onClick={() => history.back()} aria-label="Zurück">
          <ChevronLeft size={24} />
        </button>
        <h1>{tpl.name}</h1>
      </header>
      <div class="pills">
        <button class="pill" onClick={() => openSheet('algo')}>
          <CalendarDays size={16} /> {base.cycle.off ? 'Ohne Zyklus' : `Woche ${base.cycle.n}/5 · ${base.cycle.label}`}
        </button>
        <span class="pill">
          <Gauge size={16} /> RIR {base.cycle.rir} · {MODE_LABEL[base.mode] || 'Normal'}
        </span>
        <span class="pill">
          <Clock size={16} /> ~{estMinutes(items)} Minuten
        </span>
        <span class="pill">
          <MapPin size={16} /> {tpl.away ? 'Unterwegs' : equipLabel(setup)}
        </span>
      </div>
      {base.modeLabel && <div class={'notice small ' + (base.mode === 'light' || base.mode === 'comeback' ? 'notice--info' : 'notice--ok')}>{base.modeLabel}</div>}
      {items.length > 0 &&
        (() => {
          const mm = musclesOf(
            items.map((it) => it.exId),
            mgOf,
          );
          return (
            <section class="card bmcard">
              <BodyMap sex={S.profile && S.profile.sex === 'w' ? 'w' : 'm'} primary={mm.primary} secondary={mm.secondary} sore={soreOf(getDay(todayKey()).form)} size="sm" />
              <div class="bmlegend">
                <span>
                  <i style={{ background: 'var(--accent)' }} />
                  trainiert: {mm.primary.map((m) => MUSCLE_LABEL[m]).join(', ')}
                </span>
              </div>
            </section>
          );
        })()}
      {base.notes.map((n) => (
        <div class="notice notice--warn small">
          <TriangleAlert size={15} />
          <span>{n}</span>
        </div>
      ))}
      <div class="exlist">
        {items.map((it, i) => (
          <div class="excard-wrap">
            <ExCard it={it} highlight={i === 0} onSwap={() => swap(it)} />
            <div class="excard-tools">
              <button class="btn--link small" onClick={() => move(it, -1)} disabled={idxOf(it) <= 0} aria-label="Nach oben">
                <ArrowUp size={14} />
              </button>
              <button class="btn--link small" onClick={() => move(it, 1)} disabled={idxOf(it) < 0 || idxOf(it) >= ids.length - 1} aria-label="Nach unten">
                <ArrowDown size={14} />
              </button>
              <button class="btn--link small" onClick={() => openSheet('exopts', { exId: it.exId })}>
                <SlidersHorizontal size={14} /> Einstellen
              </button>
              <button class="btn--link small danger" onClick={() => remove(it)}>
                <X size={14} /> Entfernen
              </button>
              {it.harder && (
                <button
                  class="btn--link small"
                  onClick={() => {
                    const i = idxOf(it);
                    const next = ids.slice();
                    if (i >= 0) next[i] = it.harder;
                    else next.push(it.harder);
                    saveIds(next);
                    toast(`${EXERCISES[it.harder].name} übernommen`);
                  }}
                >
                  <ArrowUp size={14} /> {EXERCISES[it.harder].name}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <button class="btn btn--block" onClick={add}>
        <Plus size={18} /> Übung hinzufügen
      </button>
      {(tpl.my || custom) && !tpl.away && extras.length > 0 && (
        <div class="sportsugg">
          <span class="small muted">Passend zu {sportOf(setup).name} {sportOf(setup).emoji}:</span>
          <div class="chips chips--wrap">
            {extras.slice(0, 6).map((x) => (
              <Chip small onClick={() => (saveIds([...ids, x]), toast(`${EXERCISES[x].name} hinzugefügt`))}>
                + {EXERCISES[x].name}
              </Chip>
            ))}
          </div>
        </div>
      )}
      <p class="small muted center">
        Änderungen werden dauerhaft in deinem Plan gespeichert.{' '}
        {custom && (
          <button
            class="btn--link small"
            onClick={async () => {
              if (await ask(`${tpl.name} auf den Standard-Plan zurücksetzen?`, { ok: 'Zurücksetzen' })) {
                saveTraining({ custom: { ...((S.training && S.training.custom) || {}), [sessionId]: null } });
                toast('Zurückgesetzt');
              }
            }}
          >
            Auf Standard zurücksetzen
          </button>
        )}
      </p>
      <div class="startbar">
        {S.active ? (
          <button class="btn startbar__go" onClick={() => (S.active.sessionId === sessionId ? nav('/workout') : startWorkout(sessionId))}>
            {S.active.sessionId === sessionId ? 'Weiter trainieren' : `${S.active.name} läuft`} <Play size={20} fill="currentColor" />
          </button>
        ) : (
          <button class="btn startbar__go" onClick={() => startWorkout(sessionId)}>
            Starten <Play size={20} fill="currentColor" />
          </button>
        )}
      </div>
    </div>
  );
}
