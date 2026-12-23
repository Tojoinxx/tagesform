import { useState } from 'preact/hooks';
import { useS, S, saveTraining, toast, closeSheet, openSheet, patchDay, ask } from '../lib/store.js';
import { breaksList, breakOn, SPORT_PROFILE, offseasonOf, seasonSetup, sportOf, splitsFor, recommendSplit, dayShort, isSportEntry } from '../lib/training.js';
import { SESSIONS } from '../lib/exercises.js';
import { todayKey, addDays, uid, fmtShortDate, weekStart, parseKey } from '../lib/util.js';
import { Sheet, Seg, Field } from './common.jsx';
import { Thermometer, Palmtree, Trash2, Check, Play, Snowflake, ChevronRight } from 'lucide-preact';

const EQUIP = [
  { id: 'koerper', label: 'Nichts dabei', hint: 'Körpergewicht – draußen, im Zimmer, Spielplatz' },
  { id: 'kh', label: 'Kurzhanteln / kleines Hotel-Gym', hint: 'Plan mit Kurzhanteln' },
  { id: 'gym', label: 'Richtiges Gym', hint: 'Normaler Plan läuft weiter' },
  { id: 'frei', label: 'Gar nicht trainieren', hint: 'Erholung – nach dem Urlaub sanfter Wiedereinstieg' },
];

export const breakLabel = (b) => (b.type === 'krank' ? 'Krank' : 'Urlaub');
export const breakEmoji = (t) => (t === 'krank' ? '🤒' : '🏖️');
const fmtRange = (b) => `${fmtShortDate(b.from)}${b.to ? ' – ' + fmtShortDate(b.to) : ' – offen'}`;

function saveBreak(b) {
  const tr = S.training || {};
  saveTraining({ breaks: { ...(tr.breaks || {}), [b.id]: b } });
}
export function endBreak(b, k = todayKey()) {
  const tr = S.training || {};
  // Am selben Tag wieder gesund → Eintrag einfach löschen
  if (b.from >= k) return saveTraining({ breaks: { ...(tr.breaks || {}), [b.id]: null } });
  saveBreak({ ...b, to: addDays(k, -1) });
}
function deleteBreak(b) {
  const tr = S.training || {};
  saveTraining({ breaks: { ...(tr.breaks || {}), [b.id]: null } });
}

/** Krank melden oder Urlaub eintragen */
export function BreakSheet({ type: type0 = 'krank', edit }) {
  const t = todayKey();
  const [b, setB] = useState(() => edit || { id: uid().slice(0, 8), type: type0, from: t, to: type0 === 'urlaub' ? addDays(t, 7) : null, fever: false, equip: 'koerper', perWeek: 2, run: 1 });
  const set = (p) => setB((o) => ({ ...o, ...p }));
  const valid = b.from && (b.type === 'krank' || (b.to && b.to >= b.from));
  return (
    <Sheet
      title={b.type === 'krank' ? 'Krank melden' : 'Urlaub eintragen'}
      footer={
        <button
          class="btn btn--primary btn--block btn--lg"
          disabled={!valid}
          onClick={() => {
            saveBreak(b);
            toast(b.type === 'krank' ? 'Gute Besserung! Training pausiert.' : 'Urlaub eingetragen 🏖️');
            closeSheet();
          }}
        >
          <Check size={18} /> Speichern
        </button>
      }
    >
      <Seg
        value={b.type}
        onChange={(v) => set({ type: v, to: v === 'urlaub' ? b.to || addDays(b.from, 7) : null })}
        options={[
          { id: 'krank', label: '🤒 Krank' },
          { id: 'urlaub', label: '🏖️ Urlaub' },
        ]}
      />
      <div class="row">
        <Field label={b.type === 'krank' ? 'Krank seit' : 'Von'}>
          <input class="input" type="date" value={b.from} onInput={(e) => set({ from: e.currentTarget.value })} />
        </Field>
        <Field label={b.type === 'krank' ? 'Bis (optional)' : 'Bis'}>
          <input class="input" type="date" value={b.to || ''} min={b.from} onInput={(e) => set({ to: e.currentTarget.value || null })} />
        </Field>
      </div>
      {b.type === 'krank' ? (
        <>
          <label class="toggle">
            <span>
              <b>Fieber oder Beschwerden unterhalb des Halses</b>
              <small class="muted">Husten, Gliederschmerzen, Magen-Darm. Dann wird der Wiedereinstieg vorsichtiger.</small>
            </span>
            <input type="checkbox" checked={!!b.fever} onChange={(e) => set({ fever: e.currentTarget.checked })} />
          </label>
          <p class="small muted">Kein Enddatum? Kein Problem – tippe einfach auf „Wieder gesund“, sobald es dir besser geht. Danach startest du automatisch leichter.</p>
        </>
      ) : (
        <>
          <Field group label="Was hast du im Urlaub zur Verfügung?">
            <div class="opts">
              {EQUIP.map((x) => (
                <button type="button" class={'opt' + (b.equip === x.id ? ' opt--on' : '')} onClick={() => set({ equip: x.id })} aria-pressed={b.equip === x.id}>
                  <b>{x.label}</b>
                  <span>{x.hint}</span>
                </button>
              ))}
            </div>
          </Field>
          {(b.equip === 'koerper' || b.equip === 'kh') && (
            <Field group label="Kraft-Einheiten pro Woche" hint="2× reicht, um die Muskeln zu erhalten – wenn die Sätze fordernd sind.">
              <Seg value={String(b.perWeek)} onChange={(v) => set({ perWeek: Number(v) })} options={[1, 2, 3].map((n) => ({ id: String(n), label: n + '×' }))} />
            </Field>
          )}
          {b.equip !== 'gym' && b.equip !== 'frei' && (
            <Field group label="Laufen pro Woche">
              <Seg value={String(b.run)} onChange={(v) => set({ run: Number(v) })} options={[0, 1, 2].map((n) => ({ id: String(n), label: n ? n + '×' : 'Nein' }))} />
            </Field>
          )}
        </>
      )}
    </Sheet>
  );
}

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const winterSplit = (st) => {
  const l = splitsFor(st);
  return (l.find((x) => x.sport) || l[0]).id;
};
/** Wochentage, an denen zuletzt Vereinstraining eingetragen war (mind. 3× in 90 Tagen) */
function usualSportDays() {
  const n = {};
  const from = addDays(todayKey(), -90);
  Object.keys(S.days || {}).forEach((k) => {
    if (k < from || !((S.days[k] && S.days[k].training) || []).some((t) => isSportEntry(t) && !/spiel/i.test(t.type || ''))) return;
    const d = parseKey(k).getDay();
    n[d] = (n[d] || 0) + 1;
  });
  return WEEK.filter((d) => n[d] >= 3);
}

/** Winterpause: Vereinssport ruht bis zu einem Datum, so lange gilt ein eigener Gym-Plan */
export function WinterSheet() {
  const t = todayKey();
  const cur = offseasonOf();
  const run = cur && cur.back > t ? cur : null;
  const base = seasonSetup();
  const sp = sportOf(base);
  // Pause schon von Hand eingestellt? Dann kennt die App den Saisonplan nicht mehr → einmal abfragen
  const manual = !run && (!(base.handballDays || []).length || base.season === 'off');
  const [back, setBack] = useState(run ? run.back : addDays(weekStart(t), 21));
  const [n, setN] = useState(run ? run.perWeek : manual && base.perWeek >= 3 ? base.perWeek : 4);
  const [split, setSplit] = useState(run ? run.split : manual && base.planType !== 'eigen' ? base.split : null);
  const [days, setDays] = useState((run ? run.gymDays : manual ? base.gymDays : null) || []);
  const [hb, setHb] = useState(() => (base.handballDays || []).length ? base.handballDays : usualSportDays());
  const [sn, setSn] = useState(2);
  const list = splitsFor({ ...base, perWeek: n });
  const sel = list.some((x) => x.id === split) ? split : winterSplit({ ...base, perWeek: n });
  const flip = (l, set, d) => set(l.includes(d) ? l.filter((x) => x !== d) : [...l, d]);
  const few = days.length > 0 && days.length < n;
  const valid = back > t && !few && (!manual || hb.length > 0);
  const save = () => {
    const offseason = { from: run ? run.from : t, back, perWeek: n, split: sel, gymDays: days.length ? days : null, planType: 'auto', freqMy: true };
    const patch = { offseason };
    if (manual) {
      const next = { ...base, season: 'on', handballDays: hb, perWeek: sn, gymDays: null };
      patch.setup = { ...next, split: recommendSplit(next).id };
    }
    saveTraining(patch);
    toast(`Winterpause bis ${fmtShortDate(addDays(back, -1))} – ${n}× Gym pro Woche`);
    closeSheet();
  };
  const end = async () => {
    if (!(await ask(`${sp.name} und dein Saisonplan gelten dann ab heute wieder.`, { title: 'Winterpause beenden?', ok: 'Beenden' }))) return;
    saveTraining({ offseason: { ...run, back: t } });
    toast('Winterpause beendet – dein Saisonplan gilt wieder');
    closeSheet();
  };
  return (
    <Sheet
      title="Winterpause"
      tall
      footer={
        <button class="btn btn--primary btn--block btn--lg" disabled={!valid} onClick={save}>
          <Check size={18} /> {run ? 'Speichern' : 'Winterpause starten'}
        </button>
      }
    >
      <p class="small muted">Bis dahin plant die App ohne {sp.name} und ohne Spiele. Danach gilt automatisch wieder dein Saisonplan. Gewichte und Verlauf bleiben.</p>
      <Field label={`${sp.name} startet wieder am`} hint={back > t ? null : 'Bitte ein Datum nach heute wählen.'}>
        <input class="input" type="date" value={back} min={addDays(t, 1)} onInput={(e) => setBack(e.currentTarget.value || '')} />
      </Field>
      <Field group label="Gym pro Woche in der Pause">
        <Seg value={String(n)} onChange={(v) => setN(Number(v))} options={[2, 3, 4, 5].map((x) => ({ id: String(x), label: x + '×' }))} />
      </Field>
      <Field group label="Gym-Tage" hint={few ? `Für ${n} Einheiten brauchst du mindestens ${n} Tage – oder keinen auswählen.` : days.length ? null : 'Nichts gewählt = die App verteilt flexibel, auch aufs Wochenende.'}>
        <div class="daypick">
          {WEEK.map((d) => (
            <button type="button" class={'daypick__d' + (days.includes(d) ? ' daypick__d--on' : '')} onClick={() => flip(days, setDays, d)} aria-pressed={days.includes(d)}>
              {dayShort(d)}
            </button>
          ))}
        </div>
      </Field>
      {manual ? (
        <section class="card form">
          <h3>Nach der Pause</h3>
          <p class="small muted">Dein Plan steht schon auf Pause. Sag mir einmal, wie es in der Saison weitergeht.</p>
          <Field group label={`${sp.name}-Training an`} hint={hb.length ? null : 'Bitte mindestens einen Tag wählen.'}>
            <div class="daypick">
              {WEEK.map((d) => (
                <button type="button" class={'daypick__d' + (hb.includes(d) ? ' daypick__d--on' : '')} onClick={() => flip(hb, setHb, d)} aria-pressed={hb.includes(d)}>
                  {dayShort(d)}
                </button>
              ))}
            </div>
          </Field>
          <Field group label="Gym pro Woche in der Saison">
            <Seg value={String(sn)} onChange={(v) => setSn(Number(v))} options={[1, 2, 3, 4].map((x) => ({ id: String(x), label: x + '×' }))} />
          </Field>
        </section>
      ) : (
        <div class="notice notice--ok small">
          <span>
            Danach wieder: <b>{base.perWeek}× Gym</b> und {sp.name} am <b>{WEEK.filter((d) => (base.handballDays || []).includes(d)).map((d) => dayShort(d)).join(', ')}</b>
          </span>
        </div>
      )}
      <Field group label="Aufteilung">
        <div class="opts">
          {list.map((x) => (
            <button type="button" class={'opt' + (sel === x.id ? ' opt--on' : '')} onClick={() => setSplit(x.id)} aria-pressed={sel === x.id}>
              <b>{x.name}</b>
              <span>{x.hint}</span>
              <span class="opt__sess">{x.rot.map((id) => SESSIONS[id].short).join(' · ')}</span>
            </button>
          ))}
        </div>
      </Field>
      {run && (
        <button class="btn btn--block" onClick={end}>
          Pause jetzt beenden
        </button>
      )}
    </Sheet>
  );
}

/** Hinweis im Plan-Formular, solange die Winterpause läuft */
export function WinterNote() {
  const o = offseasonOf();
  const sp = sportOf(seasonSetup());
  return (
    <div class="notice notice--ok small">
      <span>
        ❄️ <b>Winterpause:</b> Häufigkeit, Aufteilung und Gym-Tage änderst du hier nur für die Pause. {sp.name} und dein Saisonplan kommen ab {fmtShortDate(o.back)} von selbst zurück.
      </span>
    </div>
  );
}

function WinterRow() {
  const t = todayKey();
  const sp = sportOf(seasonSetup());
  if (sp.id === 'keiner') return null;
  const o = offseasonOf();
  if (o && o.back > t)
    return (
      <button class="brkrow brkrow--tap" onClick={() => openSheet('winter')}>
        <span>
          ❄️ <b>Winterpause</b> <span class="small muted">{sp.name} wieder ab {fmtShortDate(o.back)}</span>
          <small class="muted"> · {o.perWeek}× Gym</small>
        </span>
        <ChevronRight size={18} class="muted" />
      </button>
    );
  return (
    <>
      {o && weekStart(o.back) === weekStart(t) && <p class="small muted">❄️ Winterpause vorbei – dein Saisonplan gilt wieder.</p>}
      <button class="btn btn--block" onClick={() => openSheet('winter')}>
        <Snowflake size={17} /> Winterpause bis …
      </button>
    </>
  );
}

/** Übersicht: Krank melden / Urlaub, laufende & geplante Pausen */
export function BreakCard() {
  useS();
  const t = todayKey();
  const list = breaksList().filter((b) => !b.to || b.to >= t);
  return (
    <section class="card brkcard">
      <div class="row">
        <button class="btn btn--grow" onClick={() => openSheet('break', { type: 'krank' })}>
          <Thermometer size={17} /> Krank melden
        </button>
        <button class="btn btn--grow" onClick={() => openSheet('break', { type: 'urlaub' })}>
          <Palmtree size={17} /> Urlaub
        </button>
      </div>
      <WinterRow />
      {list.map((b) => (
        <div class="brkrow">
          <span>
            {breakEmoji(b.type)} <b>{breakLabel(b)}</b> <span class="small muted">{fmtRange(b)}</span>
            {b.type === 'urlaub' && <small class="muted"> · {(EQUIP.find((x) => x.id === b.equip) || EQUIP[0]).label}</small>}
          </span>
          <button class="iconbtn danger" onClick={async () => (await ask(`${breakLabel(b)} (${fmtRange(b)}) löschen?`, { ok: 'Löschen', danger: true })) && deleteBreak(b)} aria-label="Eintrag löschen">
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </section>
  );
}

/** Kopf der Heute-Karte bei Krankheit */
export function SickPanel({ rec }) {
  const b = rec.brk;
  return (
    <>
      <div class="today-tr__head">
        <span class="today-tr__badge">
          🤒<small>Tag {rec.sinceDays}</small>
        </span>
        <div>
          <h2>Gute Besserung!</h2>
          <p class="muted small">Training ist pausiert{b.to ? ` bis ${fmtShortDate(b.to)}` : ''}. Erholung geht jetzt vor.</p>
        </div>
      </div>
      <div class="notice notice--info small">
        <span>
          {b.fever ? (
            <>
              <b>Mit Fieber oder Beschwerden unterhalb des Halses: kein Sport.</b> Training mit Infekt belastet Herz und Immunsystem (Risiko Herzmuskelentzündung). Viel trinken, schlafen, normal essen.
            </>
          ) : (
            <>
              <b>Faustregel „Neck Check“:</b> Nur Schnupfen oder Halskratzen ohne Fieber → ein lockerer Spaziergang ist ok. Fieber, Husten, Gliederschmerzen → komplett pausieren.
            </>
          )}
        </span>
      </div>
      <p class="small muted">Wenn du wieder fit bist, startet die App automatisch leichter ({b.fever ? '2 Einheiten ca. 20 % / 10 % leichter' : 'ab 3 Tagen krank: 1 Einheit ca. 10 % leichter'}), Sprünge erst danach.</p>
      <button class="btn btn--primary btn--block" onClick={() => (endBreak(b), toast('Willkommen zurück! 💪'))}>
        <Check size={18} /> Wieder gesund
      </button>
    </>
  );
}

/** Lauf-Einheit im Urlaub: Anleitung + als erledigt eintragen */
export function CardioPanel({ sessionId }) {
  const ss = SESSIONS[sessionId];
  const [min, setMin] = useState(ss.minutes || 30);
  const done = () => {
    const k = todayKey();
    const id = uid();
    patchDay(k, (d) => ({
      workouts: [...(d.workouts || []), { id, sessionId, name: ss.name, startedAt: Date.now() - min * 60000, finishedAt: Date.now(), minutes: min, mode: 'normal', items: [] }],
      training: [...(d.training || []), { id: uid(), type: 'Laufen', session: ss.name, minutes: min, rpe: sessionId === 'LAUF2' ? 'hart' : 'locker', workoutId: id, at: Date.now() }],
    }));
    toast('Lauf eingetragen 🏃');
  };
  return (
    <>
      <ol class="cardio">
        {ss.steps.map((x, i) => (
          <li>
            <span class="exsteps__n">{i + 1}</span>
            <span>{x}</span>
          </li>
        ))}
      </ol>
      <div class="row">
        <Field group label="Dauer (Minuten)">
          <Seg value={String(min)} onChange={(v) => setMin(Number(v))} options={[20, 30, 40, 50, 60].map((n) => ({ id: String(n), label: String(n) }))} />
        </Field>
      </div>
      <button class="btn btn--primary btn--block" onClick={done}>
        <Check size={18} /> Gelaufen – eintragen
      </button>
    </>
  );
}

export { SPORT_PROFILE, breakOn };
