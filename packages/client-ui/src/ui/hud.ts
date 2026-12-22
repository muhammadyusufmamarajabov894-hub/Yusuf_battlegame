import type { GameConfig } from '../config/loader';

export interface HudState {
  playerName: string;
  honorLevel: string;
  honorPoints: number;
  honorNextPoints: number;
  gold: number;
  unitsPlaced: number;
  maxUnits: number;
  armyValue: number;
}

export function createDefaultHudState(): HudState {
  return {
    playerName: 'Commander',
    honorLevel: 'VIII',
    honorPoints: 724,
    honorNextPoints: 800,
    gold: 1782,
    unitsPlaced: 0,
    maxUnits: 15,
    armyValue: 49,
  };
}

export class Hud {
  private root: HTMLElement;
  private state: HudState;

  constructor(root: HTMLElement, config: GameConfig) {
    this.root = root;
    this.state = createDefaultHudState();
    this.state.maxUnits = config.maxUnitsPerArmy;
    this.render();
  }

  getState(): Readonly<HudState> {
    return this.state;
  }

  setState(patch: Partial<HudState>): void {
    this.state = { ...this.state, ...patch };
    this.render();
  }

  private render(): void {
    const s = this.state;
    const progress = Math.max(0, Math.min(1, s.honorPoints / s.honorNextPoints));
    this.root.innerHTML = `
      <div class="hud-bar">
        <div class="hud-avatar" title="Honor Level ${s.honorLevel}">${s.honorLevel}</div>
        <div class="hud-player">
          <span class="hud-player-name">${escapeHtml(s.playerName)}</span>
          <span class="hud-player-honor">${s.honorPoints} pts &middot; next ${s.honorNextPoints}</span>
        </div>
        <div class="hud-stat" title="Gold">🪙 <b>${s.gold}</b></div>
        <div class="hud-stat" title="Units">⚑ <b>${s.unitsPlaced}/${s.maxUnits}</b></div>
        <div class="hud-stat" title="Army value">🏰 <b>${s.armyValue}</b></div>
        <div class="hud-stat" title="Honor progress">${Math.round(progress * 100)}%</div>
      </div>
    `;
  }
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function showToast(message: string, durationMs = 2200): void {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  root.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, durationMs);
}
