import { render } from 'preact';
import { useEffect, useErrorBoundary, useState } from 'preact/hooks';
import { useS, boot, setS, S, patchDay, openSheet, toast } from './lib/store.js';
import { todayKey, lsGet, timeOfDayMeal } from './lib/util.js';
import { useRoute, nav } from './ui/router.js';
import { Today } from './ui/today.jsx';
import { Training } from './ui/training.jsx';
import { Workout, PlanChangesSheet } from './ui/workout.jsx';
import { Settings, applyTheme } from './ui/settings.jsx';
import { Onboarding } from './ui/onboarding.jsx';
import { Login } from './ui/login.jsx';
import { Toast, AskHost } from './ui/common.jsx';
import { Logo } from './ui/logo.jsx';
import { AddSheet, AmountSheet, EntrySheet, CustomSheet, PhotoSheet, LabelSheet, BarcodeSheet, VoiceSheet } from './ui/addfood.jsx';
import { SuggestSheet } from './ui/suggest.jsx';
import { ExerciseSheet, SessionPage, ExercisePicker, ActiveConflictSheet } from './ui/exui.jsx';
import { AlgoSheet, RirSheet } from './ui/algo.jsx';
import { ImportSheet } from './ui/importsheet.jsx';
import { WellnessSheet } from './ui/form.jsx';
import { PlanEditor, ExOptsSheet } from './ui/planeditor.jsx';
import { BreakSheet, WinterSheet } from './ui/breaks.jsx';
import { SummarySheet } from './ui/progress.jsx';
import { WorkoutEditSheet, WeightFixSheet } from './ui/wedit.jsx';
import { Stats } from './ui/stats.jsx';
import { CycleReviewSheet } from './ui/review.jsx';
import { RecapSheet } from './ui/recap.jsx';
import { importFromHealth } from './lib/health.js';
import { installViewportFix, blockPinchZoom } from './lib/viewport.js';
import { PlanLinkSheet, planFromQuery } from './ui/planlink.jsx';
import { FormCheckSheet, CheckViewSheet, CheckCompareSheet } from './ui/formcheck.jsx';
import { House, ChartColumn, Dumbbell, Settings as SettingsIcon } from 'lucide-preact';

applyTheme(lsGet('tf.theme', 'system'));
installViewportFix();
blockPinchZoom();
setS({ day: todayKey() });

const SHEETS = { add: AddSheet, amount: AmountSheet, entry: EntrySheet, custom: CustomSheet, photo: PhotoSheet, label: LabelSheet, barcode: BarcodeSheet, suggest: SuggestSheet, exercise: ExerciseSheet, algo: AlgoSheet, pick: ExercisePicker, import: ImportSheet, wellness: WellnessSheet, rir: RirSheet, exopts: ExOptsSheet, break: BreakSheet, winter: WinterSheet, summary: SummarySheet, planlink: PlanLinkSheet, voice: VoiceSheet, activeconflict: ActiveConflictSheet, planchanges: PlanChangesSheet, formcheck: FormCheckSheet, checkview: CheckViewSheet, checkcompare: CheckCompareSheet, wedit: WorkoutEditSheet, wfix: WeightFixSheet, cyclereview: CycleReviewSheet, recap: RecapSheet };

function SheetHost() {
  const s = useS();
  if (!s.sheet) return null;
  const C = SHEETS[s.sheet.name];
  return C ? <C key={s.sheet.id} {...s.sheet.props} /> : null;
}

const TABS = [
  { path: '/', label: 'Heute', Icon: House },
  { path: '/woche', label: 'Statistik', Icon: ChartColumn },
  { path: '/training', label: 'Training', Icon: Dumbbell },
  { path: '/einstellungen', label: 'Einstellungen', Icon: SettingsIcon },
];

/** Direkt-Links für iPhone-Kurzbefehle, z. B. #/?do=wasser&ml=250 */
function runAction(q) {
  const k = todayKey();
  const meal = q.mahlzeit || timeOfDayMeal();
  setS({ day: k });
  switch (q.do) {
    case 'wasser': {
      const ml = Math.max(50, Math.min(2000, Number(q.ml) || 250));
      patchDay(k, (d) => ({ waterMl: (d.waterMl || 0) + ml }));
      toast(`+${ml} ml Wasser 💧`);
      break;
    }
    case 'obst':
      patchDay(k, (d) => ({ fvExtra: (d.fvExtra || 0) + 1 }));
      toast('+1 Portion Obst/Gemüse 🍎');
      break;
    case 'essen':
    case 'foto':
      openSheet('add', { dayKey: k, meal });
      break;
    case 'sprechen':
      openSheet('voice', { dayKey: k, meal: q.mahlzeit || null });
      break;
    case 'scan':
      openSheet('barcode', { dayKey: k, meal });
      break;
    case 'vorschlag':
      openSheet('suggest', { dayKey: k });
      break;
    case 'health':
      toast(importFromHealth(q));
      break;
    case 'krank':
      nav('/training');
      openSheet('break', { type: 'krank' });
      break;
    case 'plan': {
      const changes = planFromQuery(q);
      nav('/training');
      if (changes) openSheet('planlink', { changes });
      else toast('Der Plan-Link ist ungültig', 'error');
      return;
    }
    case 'formcheck':
      nav('/woche');
      openSheet('formcheck', {});
      return;
    case 'training':
      return nav('/training');
    case 'woche':
      return nav('/woche');
    default:
      return;
  }
  history.replaceState(null, '', location.pathname + location.search + '#/');
}

/** Läuft ein Training? Immer sichtbar über der Navigationsleiste (außer im Training selbst) */
function LiveBar({ path }) {
  const s = useS();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!s.active) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [!!s.active]);
  if (!s.active || path === '/workout' || path === '/einheit') return null;
  const a = s.active;
  const sec = Math.max(0, Math.floor((Date.now() - a.startedAt) / 1000));
  const done = (a.items || []).reduce((n, it) => n + (it.sets || []).filter((x) => x.done).length, 0);
  const total = (a.items || []).reduce((n, it) => n + (it.sets || []).length, 0);
  const tm = `${Math.floor(sec / 3600) ? Math.floor(sec / 3600) + ':' : ''}${String(Math.floor((sec % 3600) / 60)).padStart(Math.floor(sec / 3600) ? 2 : 1, '0')}:${String(sec % 60).padStart(2, '0')}`;
  return (
    <button class="livebar" onClick={() => nav('/workout')} aria-label={`${a.name} läuft – weiter trainieren`}>
      <span class="livebar__dot" />
      <span class="livebar__txt">
        <b>{a.name} läuft</b>
        <small class="tnum">
          {tm} · {done}/{total} Sätze
        </small>
      </span>
      <span class="livebar__go">Weiter →</span>
    </button>
  );
}

function Shell() {
  const r = useRoute();
  useEffect(() => {
    if (r.query.do) runAction(r.query);
  }, [r.query.do, r.query.ml, r.query.mahlzeit, r.query.gewicht, r.query.schritte, r.query.aktiv, r.query.schlaf, r.query.x, r.query.split, r.query.lauf]);
  const page =
    r.path === '/woche' ? <Stats query={r.query} /> : r.path === '/training' || r.path === '/tagesform' ? <Training /> : r.path === '/workout' ? <Workout /> : r.path === '/einheit' ? <SessionPage query={r.query} key={r.query.s} /> : r.path === '/plan' ? <PlanEditor /> : r.path === '/einstellungen' ? <Settings query={r.query} /> : <Today />;
  return (
    <>
      <div class={'tint tint--' + (r.path === '/woche' ? (r.query.tab === 'training' ? 'training' : 'woche') : r.path === '/training' || r.path === '/einheit' || r.path === '/plan' ? 'training' : r.path === '/einstellungen' || r.path === '/workout' ? 'none' : 'heute')} aria-hidden="true" />
      <main class="main" key={r.path}>{page}</main>
      <LiveBar path={r.path} />
      <nav class="tabbar" aria-label="Navigation">
        {TABS.map(({ path, label, Icon }) => (
          <button
            class={'tab' + (r.path === path || (path === '/training' && (r.path === '/workout' || r.path === '/einheit' || r.path === '/plan')) ? ' tab--on' : '')}
            onClick={() => {
              if (path === '/' && r.path === '/') setS({ day: todayKey() });
              nav(path);
            }}
            aria-current={r.path === path ? 'page' : undefined}
          >
            <Icon size={22} />
            {path === '/training' && S.active && r.path !== '/workout' && <i class="tab__live" aria-label="Training läuft" />}
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <SheetHost />
      <div class="statusbar-cover" aria-hidden="true" />
    </>
  );
}

function Splash() {
  return (
    <div class="splash">
      <Logo size={72} />
    </div>
  );
}

function App() {
  const s = useS();
  const [crash] = useErrorBoundary((e) => console.error(e));
  if (crash) {
    window.__tfOk = true;
    setTimeout(() => window.__tfRescue && window.__tfRescue(String((crash && crash.message) || crash)), 0);
    return null;
  }
  let body;
  if (s.auth.status === 'loading') body = <Splash />;
  else if (s.auth.status === 'out') body = <Login />;
  else if (!s.profileLoaded) body = <Splash />;
  else if (!s.profile || !s.profile.onboarded) body = <Onboarding />;
  else body = <Shell />;
  if (s.auth.status !== 'loading' && (s.auth.status === 'out' || s.profileLoaded)) window.__tfOk = true;
  return (
    <>
      {body}
      <AskHost />
      <Toast />
    </>
  );
}

// Nur für automatische Tests (Adresse mit ?qa): Fenster direkt öffnen
if (/[?&]qa\b/.test(location.search)) window.__tfOpen = openSheet;
render(<App />, document.getElementById('app'));
boot();

// Tageswechsel (App bleibt über Nacht offen)
let lastToday = todayKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayKey() !== lastToday) {
    if (S.day === lastToday) setS({ day: todayKey() });
    lastToday = todayKey();
  }
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
