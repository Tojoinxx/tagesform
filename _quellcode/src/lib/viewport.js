// iOS-Fehler im Home-Bildschirm-Modus: Nach dem Schließen der Tastatur bleibt der Viewport
// manchmal „geschrumpft“ – die Navigationsleiste hängt dann mitten im Bild.
// Abhilfe: merken, wie hoch der Viewport war, und ihn bei Bedarf neu vermessen lassen
// (minimal scrollen, Scrollposition bleibt).

const isTyping = () => {
  const a = document.activeElement;
  return !!a && (a.tagName === 'TEXTAREA' || a.isContentEditable || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|file|color)$/i.test(a.type)));
};

/** Tastatur schließen, bevor ein Feld verschwindet – sonst meldet iOS das Schließen nicht und die Ansicht bleibt geschrumpft */
export const closeKeyboard = () => {
  if (typeof document !== 'undefined' && isTyping()) document.activeElement.blur();
};

export function installViewportFix() {
  if (typeof window === 'undefined') return;
  // Nur als App vom Home-Bildschirm – in Safari ändert die Werkzeugleiste die Höhe ganz normal
  const standalone = window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (!standalone && !/[?&]vvtest/.test(location.search)) return;
  const portrait = () => (window.innerWidth < window.innerHeight ? 'p' : 'l');
  const maxH = { p: 0, l: 0 };
  const note = () => {
    if (!isTyping()) maxH[portrait()] = Math.max(maxH[portrait()], window.innerHeight);
  };
  note();

  let busy = false;
  const heal = (tries = 3) => {
    if (busy || isTyping()) return;
    const want = maxH[portrait()];
    const vv = window.visualViewport;
    const stuck = (want && want - window.innerHeight > 4) || (vv && Math.abs(vv.scale - 1) < 0.01 && (window.innerHeight - vv.height > 40 || vv.offsetTop > 1));
    if (!stuck) return;
    busy = true;
    // Sanft: nur minimal scrollen, damit iOS die Ansicht neu berechnet (kein Aus-/Einblenden – das konnte weiß bleiben)
    const x = window.scrollX;
    const y = window.scrollY;
    // Nach oben anstoßen: Am Seitenende ginge es nicht weiter runter und es passierte nichts
    window.scrollTo(x, y > 0 ? y - 1 : 1);
    requestAnimationFrame(() => !isTyping() && window.scrollTo(x, y));
    setTimeout(() => {
      busy = false;
      note();
      if (tries > 1) heal(tries - 1); // hat nicht gereicht → noch einmal
    }, 300);
  };
  const later = (ms) => () => setTimeout(() => heal(), ms);

  window.addEventListener('resize', () => (note(), later(120)()));
  window.addEventListener('orientationchange', later(400));
  window.addEventListener('hashchange', later(200));
  window.addEventListener('pageshow', later(200));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && later(250)());
  // Tastatur zu: kurz warten, bis iOS die Animation beendet hat – einmal früh, einmal sicherheitshalber später
  document.addEventListener('focusout', () => {
    later(160)();
    later(600)();
  });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', later(150));
  window.__tfHealViewport = heal;
}

/** Zwei-Finger-Zoom aus (iOS ignoriert dafür die Viewport-Einstellung) – die Foto-Großansicht zoomt selbst */
export function blockPinchZoom() {
  const allowed = (e) => e.target && e.target.closest && e.target.closest('[data-zoom]');
  const stop = (e) => {
    if (!allowed(e)) e.preventDefault();
  };
  ['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, stop, { passive: false }));
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches && e.touches.length > 1 && !allowed(e)) e.preventDefault();
    },
    { passive: false },
  );
}
