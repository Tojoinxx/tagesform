import { useState, useEffect, useRef } from 'preact/hooks';
import { maybeUpdateTdee } from '../lib/body.js';
import { dayTargets, gameHint } from '../lib/daytargets.js';
import { saveProfile, toast } from '../lib/store.js';
import { useS, getDay, patchDay, openSheet, setS } from '../lib/store.js';
import { daySums, mealSums, MEALS, targetsOf } from '../lib/nutrition.js';
import { addDays, fmtDayTitle, fmtShortDate, liters, n0, todayKey, parseKey, n1, isoWeek, weekStart, WD_SHORT, timeOfDayMeal } from '../lib/util.js';
import { weekPlan, setupOf, sportOf, isSportEntry, weekSetup, sessionOf, breakOn } from '../lib/training.js';
import { SESSIONS } from '../lib/exercises.js';
import { S } from '../lib/store.js';
import { Ring, Bar } from './common.jsx';
import { ChevronLeft, ChevronRight, Plus, Minus, GlassWater, Apple, Sparkles, Sunrise, Sun, Moon, Cookie, ChartColumn, HeartPulse, Dumbbell, ChevronDown, Mic, ScanBarcode } from 'lucide-preact';
import { nav } from './router.js';
import { TodayTrainingTile } from './progress.jsx';
import { FormCheckDue } from './formcheck.jsx';
import { healthOn, sendDayToHealth } from '../lib/health.js';

const MEAL_ICON = { fruehstueck: Sunrise, mittag: Sun, abend: Moon, snacks: Cookie };

/** Einträge eines Gerichts (KI-Foto, Sprache, Vorschlag) zusammenfassen – Reihenfolge bleibt */
function groupDishes(entries) {
  const out = [];
  const byId = {};
  entries.forEach((e) => {
    if (e.dish && e.dish.id) {
      if (!byId[e.dish.id]) out.push((byId[e.dish.id] = { dish: e.dish, entries: [] }));
      byId[e.dish.id].entries.push(e);
    } else out.push({ entries: [e] });
  });
  // Gericht mit nur noch einem Teil → normal anzeigen
  return out.map((g) => (g.dish && g.entries.length < 2 ? { entries: g.entries } : g));
}

function EntryRow({ e, dayKey, sub }) {
  return (
    <li>
      <button class={'entry' + (sub ? ' entry--sub' : '')} onClick={() => openSheet('entry', { dayKey, id: e.id })}>
        <span class="entry__name">
          {e.name}
          <small class="muted">
            {e.grams ? `${n0(e.grams)} ${e.unit || 'g'}` : ''}
            {e.brand ? ` · ${e.brand}` : ''}
            {sub ? ` · E ${n0(e.p)} · K ${n0(e.c)} · F ${n0(e.f)}` : ''}
          </small>
        </span>
        <span class="entry__kcal tnum">{n0(e.kcal)}</span>
      </button>
    </li>
  );
}

function DishRow({ dish, entries, dayKey }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const kcal = entries.reduce((a, e) => a + (Number(e.kcal) || 0), 0);
  const p = entries.reduce((a, e) => a + (Number(e.p) || 0), 0);
  return (
    <li class={'dishrow' + (open ? ' dishrow--open' : '')}>
      <button class="entry" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span class="entry__name">
          {dish.name}
          <small class="muted">
            {entries.length} Bestandteile · E {n0(p)} g
          </small>
        </span>
        <span class="entry__kcal tnum">{n0(kcal)}</span>
        <ChevronDown size={16} class={'dishrow__chev' + (open ? ' is-open' : '')} />
      </button>
      {open && (
        <ul class="entries entries--sub">
          {entries.map((e) => (
            <EntryRow key={e.id} e={e} dayKey={dayKey} sub />
          ))}
          <li>
            <button
              class="btn--link small dishrow__del"
              onClick={() => {
                if (!sure) {
                  setSure(true);
                  setTimeout(() => setSure(false), 3000);
                  return;
                }
                const ids = new Set(entries.map((e) => e.id));
                patchDay(dayKey, (d) => ({ entries: (d.entries || []).filter((e) => !ids.has(e.id)) }));
              }}
            >
              {sure ? 'Wirklich löschen? Nochmal tippen' : 'Ganzes Gericht löschen'}
            </button>
          </li>
        </ul>
      )}
    </li>
  );
}

/** Ballaststoffe (Ziel), Zucker, gesättigte Fette, Salz (Obergrenzen) – wie MCI */
function MicroRow({ sum, t }) {
  const items = [
    { k: 'fiber', label: 'Ballaststoffe', v: sum.fiber, max: t.fiber || 30, min: true },
    { k: 'sugar', label: 'Zucker', v: sum.sugar, max: t.sugar || 50 },
    { k: 'satFat', label: 'Ges. Fette', v: sum.satFat, max: t.satFat || 22, known: sum.knownSat },
    { k: 'salt', label: 'Salz', v: sum.salt, max: t.salt || 6, known: sum.knownSalt },
  ];
  const partial = sum.count && (sum.knownSat < sum.count || sum.knownSalt < sum.count);
  return (
    <div class="micro">
      {items.map((m) => {
        const over = !m.min && m.v > m.max;
        const pct = Math.min(100, (m.v / m.max) * 100);
        const none = m.known === 0;
        return (
          <div class={'micro__i' + (over ? ' micro__i--over' : '') + (m.min && m.v >= m.max ? ' micro__i--ok' : '')}>
            <span class="micro__l">{m.label}</span>
            <span class="micro__v tnum">
              {none ? '–' : m.k === 'salt' ? n1(m.v) : n0(m.v)}
              <small> / {m.min ? '' : 'max '}{m.k === 'salt' ? n1(m.max) : n0(m.max)} g</small>
            </span>
            <span class="micro__bar">
              <span style={{ width: (none ? 0 : pct) + '%' }} />
            </span>
          </div>
        );
      })}
      {partial ? <p class="micro__note small muted">Salz & ges. Fette nur, wo das Produkt die Werte liefert (Barcode, Etikett, KI).</p> : null}
    </div>
  );
}

export function Today() {
  const s = useS();
  // Gelernter Verbrauch: einmal pro Woche aktualisieren (wenn eingeschaltet)
  useEffect(() => {
    if (!s.profile || !s.profile.tdeeAuto) return;
    const t0 = setTimeout(() => {
      const r = maybeUpdateTdee(saveProfile);
      if (r && r.prev && Math.abs(r.kcal - r.prev) >= 50) toast(`Dein Verbrauch wurde neu berechnet: ~${r.kcal.toLocaleString('de-DE')} kcal (vorher ${r.prev.toLocaleString('de-DE')})`);
    }, 2500);
    return () => clearTimeout(t0);
  }, [s.profile && s.profile.tdeeAuto]);
  const k = s.day;
  const day = getDay(k);
  const t = dayTargets(s.profile, k);
  const gh = gameHint(k);
  const sum = daySums(day);
  const rest = t.kcal - sum.kcal;
  const isToday = k === todayKey();
  const wd = parseKey(k).getDay();
  const showWeekBanner = isToday && (wd === 0 || wd === 1);
  const formMissing = isToday && !(day.form && day.form.at);

  return (
    <div class="page">
      <header class="dayhead">
        <button class="iconbtn" onClick={() => setS({ day: addDays(k, -7) })} aria-label="Vorherige Woche">
          <ChevronLeft size={22} />
        </button>
        <button class="dayhead__title" onClick={() => setS({ day: todayKey() })}>
          <h1>{fmtDayTitle(k)}</h1>
          <span>
            {fmtDayTitle(k) !== fmtShortDate(k) ? fmtShortDate(k) + ' · ' : ''}KW {isoWeek(k)}
          </span>
        </button>
        <button class="iconbtn" onClick={() => setS({ day: addDays(k, 7) })} aria-label="Nächste Woche">
          <ChevronRight size={22} />
        </button>
      </header>
      <WeekStrip k={k} target={t.kcal} />
      {isToday && <TodayTrainingTile />}
      {gh && (
        <section class="card gamehint">
          <b>{gh.title}</b>
          <p class="small">{gh.text}</p>
        </section>
      )}
      {isToday && <FormCheckDue />}

      <section class="card summary">
        <div class="summary__top">
          <div class="summary__side">
            <span class="muted">Gegessen</span>
            <b class="tnum">{n0(sum.kcal)}</b>
          </div>
          <Ring value={sum.kcal} max={t.kcal}>
            <b class="ring__big tnum">{n0(Math.abs(rest))}</b>
            <span class="ring__small">{rest >= 0 ? 'kcal übrig' : 'kcal drüber'}</span>
          </Ring>
          <div class="summary__side">
            <span class="muted">Ziel</span>
            <b class="tnum">{n0(t.kcal)}</b>
          </div>
        </div>
        {t.kind && t.delta !== 0 && (
          <p class={'daykind daykind--' + t.kind}>
            <b>{t.kind === 'rest' ? '🛋️' : t.kind === 'game' ? '🤾' : t.kind === 'load' ? '🍝' : '🏋️'} {t.label}</b>
            <span>
              {t.delta > 0 ? '+' : '−'}
              {n0(Math.abs(t.delta))} kcal {t.delta > 0 ? 'mehr' : 'weniger'} Kohlenhydrate · Wochensumme bleibt gleich
            </span>
          </p>
        )}
        <div class="quickadd">
          <button class="btn btn--primary btn--grow" onClick={() => openSheet('add', { dayKey: k, meal: isToday ? timeOfDayMeal() : 'fruehstueck' })}>
            <Plus size={20} /> Essen eintragen
          </button>
          <button class="btn quickadd__i" onClick={() => openSheet('voice', { dayKey: k, meal: null })} aria-label="Essen einsprechen">
            <Mic size={20} />
          </button>
          <button class="btn quickadd__i" onClick={() => openSheet('barcode', { dayKey: k, meal: isToday ? timeOfDayMeal() : 'fruehstueck' })} aria-label="Barcode scannen">
            <ScanBarcode size={20} />
          </button>
        </div>
        <div class="summary__bars">
          <Bar label="Eiweiß" value={sum.p} max={t.p} color="var(--p)" />
          <Bar label="Kohlenhydrate" value={sum.c} max={t.c} color="var(--c)" />
          <Bar label="Fett" value={sum.f} max={t.f} color="var(--f)" />
        </div>
        {sum.count > 0 && <MicroRow sum={sum} t={t} />}
        {(healthOn() || day.health) && (
          <div class="healthrow">
            <span class="small muted">
              {day.health && (day.health.steps || day.health.activeKcal)
                ? `❤️ ${[day.health.steps && `${n0(day.health.steps)} Schritte`, day.health.activeKcal && `${n0(day.health.activeKcal)} kcal aktiv`].filter(Boolean).join(' · ')}`
                : '❤️ Apple Health'}
            </span>
            {healthOn() && sum.kcal > 0 && (
              <button class="btn btn--sm" onClick={() => sendDayToHealth(k)}>
                {day.healthSent ? '✓ gesendet · nochmal' : 'An Health senden'}
              </button>
            )}
          </div>
        )}
      </section>

      <div class="duo">
        <section class="card mini">
          <div class="mini__head">
            <GlassWater size={18} color="var(--water)" />
            <span>Wasser</span>
          </div>
          <div class="mini__val tnum">
            <b>{liters(sum.water)}</b> / {liters(t.water)}
          </div>
          <div class="mini__track">
            <div style={{ width: Math.min(100, (sum.water / t.water) * 100) + '%', background: 'var(--water)' }} />
          </div>
          <div class="mini__btns">
            <button class="btn btn--ghost btn--sm" onClick={() => patchDay(k, (d) => ({ waterMl: Math.max(0, (d.waterMl || 0) - 250) }))} aria-label="250 ml weniger">
              <Minus size={16} />
            </button>
            <button class="btn btn--water btn--sm" onClick={() => patchDay(k, (d) => ({ waterMl: (d.waterMl || 0) + 250 }))}>
              <Plus size={16} /> 250 ml
            </button>
          </div>
        </section>
        <section class="card mini">
          <div class="mini__head">
            <Apple size={18} color="var(--fv)" />
            <span>Obst &amp; Gemüse</span>
          </div>
          <div class="mini__val tnum">
            <b>{n1(sum.fv)}</b> / {t.fv} Port.
          </div>
          <div class="dots" aria-hidden="true">
            {Array.from({ length: t.fv }, (_, i) => (
              <span class={'dot' + (sum.fv >= i + 1 ? ' dot--on' : sum.fv > i ? ' dot--half' : '')} />
            ))}
          </div>
          <div class="mini__btns">
            <button class="btn btn--ghost btn--sm" disabled={!(day.fvExtra > 0)} onClick={() => patchDay(k, (d) => ({ fvExtra: Math.max(0, (d.fvExtra || 0) - 1) }))} aria-label="Eine Portion weniger">
              <Minus size={16} />
            </button>
            <button class="btn btn--fv btn--sm" onClick={() => patchDay(k, (d) => ({ fvExtra: (d.fvExtra || 0) + 1 }))}>
              <Plus size={16} /> Portion
            </button>
          </div>
        </section>
      </div>

      <button class="card cta" onClick={() => openSheet('suggest', { dayKey: k })}>
        <span class="cta__icon">
          <Sparkles size={22} />
        </span>
        <span class="cta__text">
          <b>Was soll ich jetzt essen?</b>
          <span>{rest > 0 ? `Vorschläge passend zu ${n0(rest)} kcal und ${n0(Math.max(0, t.p - sum.p))} g Eiweiß` : 'Leichte Ideen für den Rest des Tages'}</span>
        </span>
        <ChevronRight size={20} class="muted" />
      </button>

      {showWeekBanner && (
        <button class="card cta cta--week" onClick={() => nav('/woche' + (wd === 1 ? '?last=1' : ''))}>
          <span class="cta__icon">
            <ChartColumn size={22} />
          </span>
          <span class="cta__text">
            <b>{wd === 0 ? 'Dein Wochen-Check ist da' : 'Rückblick auf letzte Woche'}</b>
            <span>Was lief gut, was du nächste Woche anders machen kannst</span>
          </span>
          <ChevronRight size={20} class="muted" />
        </button>
      )}



      {MEALS.map((m) => {
        const ms = mealSums(day, m.id);
        const entries = (day.entries || []).filter((e) => e.meal === m.id);
        const Icon = MEAL_ICON[m.id];
        return (
          <section class="card meal" key={m.id}>
            <div class="meal__head">
              <Icon size={20} class="meal__icon" />
              <div class="meal__title">
                <h3>{m.label}</h3>
                <span class="muted tnum">{entries.length ? `${n0(ms.kcal)} kcal · E ${n0(ms.p)} g` : 'Noch nichts eingetragen'}</span>
              </div>
              <button class="addbtn" onClick={() => openSheet('add', { dayKey: k, meal: m.id })} aria-label={`${m.label} hinzufügen`}>
                <Plus size={22} />
              </button>
            </div>
            {entries.length > 0 && (
              <ul class="entries">
                {groupDishes(entries).map((g) =>
                  g.dish ? (
                    <DishRow key={g.dish.id} dish={g.dish} entries={g.entries} dayKey={k} />
                  ) : (
                    <EntryRow key={g.entries[0].id} e={g.entries[0]} dayKey={k} />
                  ),
                )}
              </ul>
            )}
          </section>
        );
      })}
      <p class="foot-note muted">Ernährung muss nicht perfekt sein – es zählt der Wochenschnitt.</p>
    </div>
  );
}

function MiniRing({ pct, over, size = 36 }) {
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} class="wk__svg">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" stroke-width="3.5" />
      {pct > 0 && (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={over ? 'var(--kcal)' : 'var(--accent)'} stroke-width="3.5" stroke-linecap="round" stroke-dasharray={`${c * Math.min(1, pct)} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      )}
    </svg>
  );
}

/** Wochenkalender: Kalorien-Ring, Gym & Vereinssport pro Tag */
function WeekStrip({ k, target }) {
  const ws = weekStart(k);
  const today = todayKey();
  const hasPlan = !!(S.training && S.training.setup);
  const setup = weekSetup(setupOf(), ws);
  const plan = hasPlan ? weekPlan(setup) : [];
  // Nach links/rechts wischen blättert eine Woche weiter
  const sw = useRef(null);
  const onEnd = (e) => {
    const a = sw.current;
    sw.current = null;
    if (!a) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - a.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(t.clientY - a.y)) setS({ day: addDays(k, dx < 0 ? 7 : -7) });
  };
  return (
    <div class="wk" role="tablist" aria-label="Woche" key={ws} onTouchStart={(e) => (sw.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })} onTouchEnd={onEnd}>
      {Array.from({ length: 7 }, (_, i) => {
        const key = addDays(ws, i);
        const d = parseKey(key);
        const wd = d.getDay();
        const day = getDay(key);
        const sum = daySums(day);
        const workouts = day.workouts || [];
        const hbDone = (day.training || []).some((t) => isSportEntry(t, setup));
        const hbPlanned = hasPlan && ((setup.handballDays || []).includes(wd) || setup.gameDay === wd);
        const gym = plan.find((p) => p.d === wd);
        const brk = hasPlan ? breakOn(key) : null;
        const tgt = dayTargets(S.profile, key).kcal || target;
        return (
          <button
            role="tab"
            aria-selected={key === k}
            class={'wk__d' + (key === k ? ' wk__d--sel' : '') + (key === today ? ' wk__d--today' : '') + (key > today ? ' wk__d--future' : '')}
            onClick={() => setS({ day: key })}
            aria-label={`${fmtDayTitle(key)}: ${n0(sum.kcal)} kcal`}
          >
            <span class="wk__wd">{WD_SHORT[wd]}</span>
            <span class="wk__ringwrap">
              <MiniRing pct={sum.kcal / tgt} over={sum.kcal > tgt * 1.1} />
              <span class="wk__num tnum">{d.getDate()}</span>
            </span>
            <span class="wk__ic">
              {brk && !workouts.length ? (
                <span class="wk__tag">{brk.type === 'krank' ? '🤒' : '🏖️'}</span>
              ) : workouts.length > 0 ? (
                <span class="wk__tag wk__tag--done">
                  <Dumbbell size={11} /> ✓
                </span>
              ) : hbDone || hbPlanned ? (
                <span class={'wk__tag' + (hbDone ? ' wk__tag--done' : '')}>{setup.gameDay === wd ? 'Spiel' : sportOf(setup).emoji || '🏅'}</span>
              ) : gym && key >= today ? (
                <span class="wk__tag wk__tag--plan">{sessionOf(gym.sessionId).short}</span>
              ) : (
                <span class="wk__tag wk__tag--empty">·</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
