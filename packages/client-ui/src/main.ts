import './styles.css';
import { loadGameConfig } from './config/loader';
import { createDefaultHudState, Hud, showToast } from './ui/hud';
import { Router } from './router';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas');
  const hudRoot = document.getElementById('hud-root');
  const screenRoot = document.getElementById('screen-root');
  const toastRoot = document.getElementById('toast-root');

  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('#game-canvas not found');
  }
  if (!hudRoot || !screenRoot) {
    throw new Error('HUD or screen root missing');
  }
  void toastRoot;

  const config = await loadGameConfig();
  const hud = new Hud(hudRoot, config);
  hud.setState(createDefaultHudState());

  const router = new Router(screenRoot, canvas, hud, config);

  // Expose minimal debug handles for QA without exposing internals.
  (window as unknown as { __ironbanner?: { router: Router } }).__ironbanner = { router };

  router.navigate('main_hub');

  // Prevent pinch/zoom interfering with canvas controls.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

  window.addEventListener('resize', () => {
    if (router.getCurrentScreen() === 'deployment') {
      router.navigate('deployment');
    }
  });

  showToast('IronBanner ready');
}

bootstrap().catch((err) => {
  console.error(err);
  const root = document.getElementById('screen-root');
  if (root) {
    root.innerHTML = `
      <div class="panel" style="margin:auto;max-width:420px;padding:20px">
        <h2 class="panel-title">Boot Error</h2>
        <p style="color:#e9e2cf;font-size:13px">${String(err)}</p>
      </div>
    `;
  }
});
