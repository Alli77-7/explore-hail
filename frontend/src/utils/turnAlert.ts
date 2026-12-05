// Gets the attention of a guest who has the ticket open when their turn comes: a short chime,
// a vibration and a blinking tab title while the page is in the background. Notifications with
// the page closed come from the server through Web Push (services/guestAlerts.ts).

function chime() {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    [880, 1175].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * 0.22;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.4);
    });
    window.setTimeout(() => context.close(), 1200);
  } catch {
    // Browsers may block sound until the page has been touched; the other alerts still run.
  }
}

let titleTimer: number | undefined;
function blinkTitle(message: string) {
  if (!document.hidden) return;
  window.clearInterval(titleTimer);
  const original = document.title;
  let showMessage = true;
  titleTimer = window.setInterval(() => {
    document.title = showMessage ? message : original;
    showMessage = !showMessage;
  }, 1000);
  const stop = () => {
    if (document.hidden) return;
    window.clearInterval(titleTimer);
    document.title = original;
    document.removeEventListener('visibilitychange', stop);
  };
  document.addEventListener('visibilitychange', stop);
}

export function alertTurn(message: string) {
  chime();
  navigator.vibrate?.([200, 100, 200]);
  blinkTitle(message);
}
