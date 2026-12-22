import {
  BattleResolver,
  DeploymentGrid,
  DeploymentValidator,
  DeterministicRng,
} from '@ironbanner/core-sim';
import type {
  BattleResult,
  Placement,
  UnitArchetype,
  UnitState,
} from '@ironbanner/core-sim';
import type { GameConfig } from './config/loader';
import { buildArchetypeMap } from './config/loader';
import { escapeHtml, showToast } from './ui/hud';
import type { Hud } from './ui/hud';
import { BoardRenderer, hitTestBoard } from './canvas/boardRenderer';
import { BattleRenderer } from './canvas/battleRenderer';
import type { BattleEvent } from '@ironbanner/core-sim';

export type ScreenName =
  | 'main_hub'
  | 'offline_lobby'
  | 'online_lobby'
  | 'deployment'
  | 'battle'
  | 'soldiers'
  | 'rankings'
  | 'offers';

export interface OnlineContract {
  mode: string;
  label: string;
  description: string;
  locked: boolean;
  winGold: number;
  rankPoints: number;
}

export interface StoryStage {
  id: number;
  label: string;
  enemyPower: number;
  rewardMin: number;
  rewardMax: number;
}

export class Router {
  private screen: ScreenName = 'main_hub';
  private readonly screenRoot: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly hud: Hud;
  private readonly config: GameConfig;
  private readonly archetypes: ReadonlyMap<string, UnitArchetype>;

  private boardRenderer: BoardRenderer;
  private battleRenderer: BattleRenderer;

  private placements: Placement[] = [];
  private selectedArchetypeId: string | null = null;
  private currentClanId: string = 'empire';
  private grid: DeploymentGrid;
  private validator: DeploymentValidator;
  private unitCounter = 0;

  private battleResult: BattleResult | null = null;
  private battleUnits: UnitState[] = [];
  private battleEvents: BattleEvent[] = [];
  private battleTick = 0;
  private battleTimer: number | null = null;
  private battleSpeed = 1;

  private onlineModes: OnlineContract[] = [
    { mode: 'duel_2vs', label: 'Duel 1v1', description: 'Random online opponent. Last commander standing wins; timer expiry compares remaining health.', locked: false, winGold: 150, rankPoints: 1 },
    { mode: 'duel_master', label: 'Duel Master', description: 'Ranked duel with stricter matchmaking. Higher stakes, same deterministic rules.', locked: false, winGold: 200, rankPoints: 2 },
    { mode: 'ffa_4', label: 'Free-for-All 4', description: 'Four commanders enter, one leaves. AI takes over disconnected armies.', locked: false, winGold: 150, rankPoints: 1 },
    { mode: 'team_2v2', label: 'Team 2v2', description: 'Coordinate placement with a random ally. Shared victory rewards.', locked: false, winGold: 150, rankPoints: 1 },
    { mode: 'team_2v2v2', label: 'Team 2v2v2', description: 'Three allied pairs clash. Last team alive wins.', locked: true, winGold: 150, rankPoints: 1 },
    { mode: 'private_2vs', label: 'Private Duel', description: 'Invite-only room. Requires an active server contract session.', locked: true, winGold: 150, rankPoints: 1 },
    { mode: 'private_4vs', label: 'Private 4VS', description: 'Invite-only four-player room.', locked: true, winGold: 150, rankPoints: 1 },
    { mode: 'private_2v2v2', label: 'Private 2v2v2', description: 'Invite-only three-team room.', locked: true, winGold: 150, rankPoints: 1 },
  ];

  private storyStages: StoryStage[] = [
    { id: 1, label: 'Stage 1 · Border Skirmish', enemyPower: 40, rewardMin: 100, rewardMax: 200 },
    { id: 2, label: 'Stage 2 · Broken Ford', enemyPower: 55, rewardMin: 100, rewardMax: 200 },
    { id: 3, label: 'Stage 3 · Ashwood Ridge', enemyPower: 70, rewardMin: 100, rewardMax: 200 },
    { id: 4, label: 'Stage 4 · Iron Pass', enemyPower: 85, rewardMin: 100, rewardMax: 200 },
    { id: 5, label: 'Stage 5 · Siege of Greyhold', enemyPower: 100, rewardMin: 100, rewardMax: 200 },
  ];

  private rankingData = [
    { rank: 1, name: 'NomongonN1', points: 7692 },
    { rank: 2, name: 'Syphilis', points: 7367 },
    { rank: 3, name: 'PH', points: 7191 },
    { rank: 4, name: 'Agat', points: 7018 },
    { rank: 5, name: 'KINGMASTE', points: 6814 },
    { rank: 6, name: 'Maroc', points: 6286 },
    { rank: 7, name: 'Jahongir', points: 6198 },
    { rank: 8, name: 'Buxoriy', points: 5885 },
  ];

  constructor(
    screenRoot: HTMLElement,
    canvas: HTMLCanvasElement,
    hud: Hud,
    config: GameConfig
  ) {
    this.screenRoot = screenRoot;
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.hud = hud;
    this.config = config;
    this.archetypes = buildArchetypeMap(config.units);
    this.grid = new DeploymentGrid(config.grid.width, config.grid.height, config.grid.allowedMaxY);
    this.validator = new DeploymentValidator(this.archetypes, config.maxUnitsPerArmy);
    this.boardRenderer = new BoardRenderer(canvas, this.ctx);
    this.battleRenderer = new BattleRenderer(canvas, this.ctx);
  }

  getCurrentScreen(): ScreenName {
    return this.screen;
  }

  navigate(screen: ScreenName): void {
    if (screen === 'battle' && this.screen !== 'battle') {
      // no-op; battle is started explicitly
    }
    this.stopBattleTimer();
    this.screen = screen;
    this.render();
  }

  private render(): void {
    switch (this.screen) {
      case 'main_hub':
        this.renderMainHub();
        break;
      case 'offline_lobby':
        this.renderOfflineLobby();
        break;
      case 'online_lobby':
        this.renderOnlineLobby();
        break;
      case 'deployment':
        this.renderDeployment();
        break;
      case 'battle':
        this.renderBattleScreen();
        break;
      case 'soldiers':
        this.renderSoldiers();
        break;
      case 'rankings':
        this.renderRankings();
        break;
      case 'offers':
        this.renderOffers();
        break;
    }
  }

  /* ---------------- Main Hub ---------------- */

  private renderMainHub(): void {
    const hudState = this.hud.getState();
    this.screenRoot.innerHTML = `
      <div class="hub-layout">
        <div class="hub-left">
          <div class="hub-title">IRONBANNER</div>
          <div class="hub-menu">
            <button class="btn btn-primary" data-action="go_online">⚔ Online Battles</button>
            <button class="btn" data-action="go_offline">🛡 Offline Battles</button>
            <button class="btn btn-ghost" data-action="go_army">🏰 Army</button>
            <button class="btn btn-ghost" data-action="go_soldiers">🛡 Soldiers</button>
            <button class="btn btn-ghost" data-action="go_rankings">🏆 Ranking</button>
            <button class="btn btn-ghost" data-action="go_offers">⭐ Offers</button>
          </div>
        </div>
        <div class="hub-center">
          <div class="hub-camp-hint">Commander's tent · Gold ${hudState.gold} · Honor VIII (${hudState.honorPoints} pts)</div>
        </div>
        <div class="hub-right">
          <div class="panel">
            <h3 class="panel-title">Daily Missions</h3>
            <div class="rank-row"><span>King Slayer</span><b>0/1</b></div>
            <div class="rank-row"><span>5000 Kills</span><b>5815/5000</b></div>
            <div class="rank-row"><span>3-In-A-Row</span><b>3/3</b></div>
          </div>
          <div class="panel">
            <h3 class="panel-title">Weekly Tournament</h3>
            <div class="rank-row"><span>Rank #30</span><b>349 Pts</b></div>
          </div>
          <div class="panel">
            <h3 class="panel-title">Daily Tournament</h3>
            <div class="rank-row"><span>Rank #51</span><b>124 Pts</b></div>
          </div>
          <div class="panel">
            <h3 class="panel-title">Hourly Tournament</h3>
            <div class="rank-row"><span>Rank #44</span><b>15 Pts</b></div>
          </div>
        </div>
      </div>
    `;

    this.bindActions({
      go_online: () => this.navigate('online_lobby'),
      go_offline: () => this.navigate('offline_lobby'),
      go_army: () => this.openDeployment('offline'),
      go_soldiers: () => this.navigate('soldiers'),
      go_rankings: () => this.navigate('rankings'),
      go_offers: () => this.navigate('offers'),
    });

    this.drawCampBackground();
  }

  private drawCampBackground(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1a1a24');
    grad.addColorStop(1, '#09090d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // Simple tent silhouettes
    ctx.fillStyle = 'rgba(216,180,90,0.08)';
    for (let i = 0; i < 5; i++) {
      const cx = w * (0.15 + i * 0.18);
      ctx.beginPath();
      ctx.moveTo(cx, h * 0.35);
      ctx.lineTo(cx - 60, h * 0.65);
      ctx.lineTo(cx + 60, h * 0.65);
      ctx.closePath();
      ctx.fill();
    }
    // Campfire glow
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.72, 10, w * 0.5, h * 0.72, 160);
    glow.addColorStop(0, 'rgba(255,170,60,0.35)');
    glow.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  /* ---------------- Offline Lobby ---------------- */

  private renderOfflineLobby(): void {
    this.screenRoot.innerHTML = `
      <div class="lobby-layout">
        <div class="lobby-list">
          ${this.storyStages.map(s => `
            <button class="lobby-item" data-stage="${s.id}">
              <span>${escapeHtml(s.label)}</span>
              <span class="lock">⚔ ${s.enemyPower}</span>
            </button>
          `).join('')}
          <button class="lobby-item" data-custom="true">
            <span>Custom Battle</span>
            <span class="lock">Sandbox</span>
          </button>
          <button class="btn btn-ghost btn-sm" data-action="back_hub">← Back</button>
        </div>
        <div class="lobby-detail panel">
          <h2>Offline Battles</h2>
          <p>Story mode: fight escalating enemy armies. Win by eliminating the enemy or holding more health when the timer expires.</p>
          <p>Custom Battle: choose any army and fight a sandbox AI.</p>
          <div class="lobby-rewards">
            <span class="reward-chip">🪙 <b>100–200</b></span>
            <span class="reward-chip">⭐ <b>+1</b></span>
            <button class="btn btn-gold" data-action="start_offline">Start Battle</button>
          </div>
        </div>
      </div>
    `;
    this.bindActions({
      back_hub: () => this.navigate('main_hub'),
      start_offline: () => {
        this.currentClanId = 'empire';
        this.openDeployment('offline');
      },
    });
    this.drawCampBackground();
  }

  /* ---------------- Online Lobby ---------------- */

  private renderOnlineLobby(): void {
    const first = this.onlineModes[0];
    if (!first) return;
    this.screenRoot.innerHTML = `
      <div class="lobby-layout">
        <div class="lobby-list">
          ${this.onlineModes.map(m => `
            <button class="lobby-item ${m.mode === first.mode ? 'active' : ''}" data-mode="${m.mode}">
              <span>${escapeHtml(m.label)}</span>
              <span class="lock">${m.locked ? '🔒' : ''}</span>
            </button>
          `).join('')}
          <button class="btn btn-ghost btn-sm" data-action="back_hub">← Back</button>
        </div>
        <div class="lobby-detail panel">
          <h2 id="online-title">${escapeHtml(first.label)}</h2>
          <p id="online-desc">${escapeHtml(first.description)}</p>
          <p class="hud-player-honor">Online lobby is wired to the server-contract interface. No local mock simulation is used.</p>
          <div class="lobby-rewards">
            <span class="reward-chip">🪙 <b>+${first.winGold}</b></span>
            <span class="reward-chip">⭐ <b>+${first.rankPoints}</b></span>
            <button class="btn btn-gold" id="online-start">Connect Match</button>
          </div>
        </div>
      </div>
    `;

    const list = this.screenRoot.querySelector('.lobby-list');
    list?.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('[data-mode]');
      if (!btn) return;
      const modeId = btn.dataset['mode'];
      const mode = this.onlineModes.find(m => m.mode === modeId);
      if (!mode) return;
      this.screenRoot.querySelectorAll('.lobby-item').forEach(el => el.classList.remove('active'));
      btn.classList.add('active');
      const title = this.screenRoot.querySelector('#online-title');
      const desc = this.screenRoot.querySelector('#online-desc');
      if (title) title.textContent = mode.label;
      if (desc) desc.textContent = mode.description;
    });

    const startBtn = this.screenRoot.querySelector<HTMLButtonElement>('#online-start');
    startBtn?.addEventListener('click', () => {
      showToast('Server contract endpoint not configured yet.');
    });

    this.bindActions({ back_hub: () => this.navigate('main_hub') });
    this.drawCampBackground();
  }

  /* ---------------- Deployment ---------------- */

  openDeployment(mode: 'offline' | 'online'): void {
    this.placements = [];
    this.selectedArchetypeId = null;
    this.grid = new DeploymentGrid(this.config.grid.width, this.config.grid.height, this.config.grid.allowedMaxY);
    this.validator = new DeploymentValidator(this.archetypes, this.config.maxUnitsPerArmy);
    this.unitCounter = 0;
    this.modeForDeployment = mode;
    this.navigate('deployment');
  }

  private modeForDeployment: 'offline' | 'online' = 'offline';

  private renderDeployment(): void {
    const selected = this.selectedArchetypeId;
    this.screenRoot.innerHTML = `
      <div class="deploy-layout">
        <div class="deploy-topbar">
          <span class="deploy-counter">Army: <b>${this.placements.length}/${this.config.maxUnitsPerArmy}</b> · Clan: <b>${escapeHtml(this.currentClanId)}</b></span>
          <div style="display:flex;gap:8px">
            <button class="btn btn-ghost btn-sm" data-action="clear_army">Clear</button>
            <button class="btn btn-gold btn-sm" data-action="start_battle">Start Battle</button>
            <button class="btn btn-ghost btn-sm" data-action="back">← Back</button>
          </div>
        </div>
        <div class="deploy-palette" id="palette">
          ${this.config.units.map(u => `
            <button class="palette-card ${selected === u.id ? 'selected' : ''}" data-arch="${escapeHtml(u.id)}">
              <span>${escapeHtml(u.displayName)}</span>
              <span class="cost">${u.footprint.w}x${u.footprint.h} · ${u.cost}★</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    const palette = this.screenRoot.querySelector('#palette');
    palette?.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('[data-arch]');
      if (!btn) return;
      const id = btn.dataset['arch'] ?? null;
      this.selectedArchetypeId = this.selectedArchetypeId === id ? null : id;
      this.render();
    });

    this.bindActions({
      clear_army: () => {
        this.placements = [];
        this.grid = new DeploymentGrid(this.config.grid.width, this.config.grid.height, this.config.grid.allowedMaxY);
        this.validator = new DeploymentValidator(this.archetypes, this.config.maxUnitsPerArmy);
        this.hud.setState({ unitsPlaced: 0 });
        this.render();
      },
      start_battle: () => this.startBattleFromDeployment(),
      back: () => this.navigate(this.modeForDeployment === 'offline' ? 'offline_lobby' : 'online_lobby'),
    });

    this.attachDeploymentCanvas();
    this.renderBoard();
  }

  private attachDeploymentCanvas(): void {
    const onPointer = (ev: PointerEvent): void => {
      if (!this.selectedArchetypeId) return;
      const hit = hitTestBoard(this.canvas, ev.clientX, ev.clientY, this.grid);
      if (!hit) return;
      this.tryPlaceAt(hit.cellX, hit.cellY);
    };
    this.canvas.onpointerdown = (ev) => {
      ev.preventDefault();
      onPointer(ev);
    };
  }

  private tryPlaceAt(cellX: number, cellY: number): void {
    const archId = this.selectedArchetypeId;
    if (!archId) return;
    const arch = this.archetypes.get(archId);
    if (!arch) return;

    const maxUnits = this.config.maxUnitsPerArmy;
    if (this.placements.length >= maxUnits) {
      showToast('Unit limit reached');
      return;
    }

    const candidate: Placement = {
      unitInstanceId: `u_${++this.unitCounter}`,
      archetypeId: archId,
      x: cellX,
      y: cellY,
    };

    const testPlacements = [...this.placements, candidate];
    const testGrid = new DeploymentGrid(
      this.config.grid.width,
      this.config.grid.height,
      this.config.grid.allowedMaxY
    );
    for (const p of this.placements) {
      const a = this.archetypes.get(p.archetypeId);
      if (a) testGrid.occupy(p.x, p.y, a.footprint.w, a.footprint.h);
    }
    const res = this.validator.validate(testPlacements, testGrid);
    if (!res.valid) {
      showToast(`${res.code}: ${res.message}`);
      return;
    }

    this.placements = testPlacements;
    this.grid = testGrid;
    this.hud.setState({ unitsPlaced: this.placements.length });
    this.renderBoard();
    this.updateDeploymentCounter();
  }

  private updateDeploymentCounter(): void {
    const counter = this.screenRoot.querySelector('.deploy-counter b');
    if (counter) counter.textContent = `${this.placements.length}/${this.config.maxUnitsPerArmy}`;
  }

  private renderBoard(): void {
    this.boardRenderer.render({
      grid: this.grid,
      archetypes: this.archetypes,
      placements: this.placements,
      selectedArchetypeId: this.selectedArchetypeId,
      hoverCell: null,
    });
  }

  /* ---------------- Battle ---------------- */

  private startBattleFromDeployment(): void {
    if (this.placements.length === 0) {
      showToast('Place at least one unit before starting.');
      return;
    }

    const playerUnits = this.buildUnitStates(this.placements, 'A');
    const aiPlacements = this.generateAiPlacements();
    const aiUnits = this.buildUnitStates(aiPlacements, 'B');

    this.battleUnits = [...playerUnits, ...aiUnits];
    this.battleResult = null;
    this.battleEvents = [];
    this.battleTick = 0;
    this.battleSpeed = 1;

    this.screen = 'battle';
    this.renderBattleScreen();
    this.runBattleReplay();
  }

  private buildUnitStates(placements: readonly Placement[], ownerId: string): UnitState[] {
    const out: UnitState[] = [];
    for (const p of placements) {
      const arch = this.archetypes.get(p.archetypeId);
      if (!arch) continue;
      out.push({
        unitId: `${ownerId}_${p.unitInstanceId}`,
        ownerId,
        archetypeId: arch.id,
        hp: arch.hp,
        maxHp: arch.hp,
        damage: arch.damage,
        attackSpeed: arch.attackSpeed,
        range: arch.range,
        armor: arch.armor,
        x: p.x,
        y: p.y,
        alive: true,
        attackCooldown: 0,
      });
    }
    return out;
  }

  private generateAiPlacements(): Placement[] {
    const out: Placement[] = [];
    const maxUnits = Math.min(6, this.config.maxUnitsPerArmy);
    const archList = this.config.units.filter(u => u.id !== 'dragons');
    let idx = 0;
    const usedGrid = new DeploymentGrid(this.config.grid.width, this.config.grid.height, this.config.grid.height - 1);

    for (let y = this.config.grid.allowedMaxY + 2; y < this.config.grid.height - 1 && out.length < maxUnits; y += 2) {
      for (let x = 2; x < this.config.grid.width - 3 && out.length < maxUnits; x += 3) {
        const arch = archList[idx % archList.length];
        idx++;
        if (!arch) continue;
        if (!usedGrid.isFree(x, y, arch.footprint.w, arch.footprint.h)) continue;
        if (y + arch.footprint.h - 1 >= this.config.grid.height) continue;
        usedGrid.occupy(x, y, arch.footprint.w, arch.footprint.h);
        out.push({
          unitInstanceId: `ai_${out.length + 1}`,
          archetypeId: arch.id,
          x,
          y,
        });
      }
    }
    return out;
  }

  private renderBattleScreen(): void {
    this.screenRoot.innerHTML = `
      <div class="battle-layout">
        <div class="battle-controls">
          <button class="btn btn-ghost btn-sm" data-action="battle_speed" data-speed="1">1×</button>
          <button class="btn btn-ghost btn-sm" data-action="battle_speed" data-speed="2">2×</button>
          <button class="btn btn-ghost btn-sm" data-action="battle_speed" data-speed="4">4×</button>
          <button class="btn btn-ghost btn-sm" data-action="back_hub">← Hub</button>
          <span class="deploy-counter">Tick: <b id="battle-tick">0</b></span>
        </div>
        <div class="battle-log" id="battle-log"></div>
      </div>
    `;

    this.screenRoot.querySelectorAll<HTMLButtonElement>('[data-action="battle_speed"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sp = Number(btn.dataset['speed'] ?? '1');
        this.battleSpeed = sp > 0 ? sp : 1;
        showToast(`Speed ${this.battleSpeed}×`);
      });
    });
    this.bindActions({ back_hub: () => this.navigate('main_hub') });
  }

  private runBattleReplay(): void {
    const config = { maxTicks: 240, gridWidth: this.config.grid.width, gridHeight: this.config.grid.height };
    const rng = new DeterministicRng('offline-battle-seed');
    const resolver = new BattleResolver(config, rng);
    const result = resolver.resolve(this.battleUnits);

    this.battleResult = result;
    this.battleEvents = result.events;
    this.battleTick = 0;

    this.stopBattleTimer();
    const intervalMs = 120;
    this.battleTimer = window.setInterval(() => {
      this.battleTick += this.battleSpeed;
      if (this.battleTick >= result.ticks) {
        this.battleTick = result.ticks;
        this.stopBattleTimer();
      }
      this.drawBattleFrame();
      this.appendBattleLog();
    }, intervalMs);
  }

  private stopBattleTimer(): void {
    if (this.battleTimer !== null) {
      window.clearInterval(this.battleTimer);
      this.battleTimer = null;
    }
  }

  private drawBattleFrame(): void {
    this.battleRenderer.render({
      gridWidth: this.config.grid.width,
      gridHeight: this.config.grid.height,
      units: this.battleUnits,
      currentTick: this.battleTick,
      maxTicks: this.battleResult?.ticks ?? 1,
      events: this.battleEvents,
      result: this.battleTick >= (this.battleResult?.ticks ?? 0) ? this.battleResult : null,
    });
    const tickEl = this.screenRoot.querySelector('#battle-tick');
    if (tickEl) tickEl.textContent = String(this.battleTick);
  }

  private appendBattleLog(): void {
    const log = this.screenRoot.querySelector('#battle-log');
    if (!log) return;
    const relevant = this.battleEvents.filter(e => e.tick <= this.battleTick).slice(-6);
    log.innerHTML = relevant.map(e => `<div>[${e.tick}] ${escapeHtml(e.type)} ${escapeHtml(e.actorId)}${e.targetId ? ' → ' + escapeHtml(e.targetId) : ''}</div>`).join('');
    log.scrollTop = log.scrollHeight;
  }

  /* ---------------- Soldiers ---------------- */

  private renderSoldiers(): void {
    this.screenRoot.innerHTML = `
      <div class="list-layout">
        <div class="deploy-topbar">
          <h2 class="panel-title" style="margin:0;font-size:16px">Soldiers &amp; Clans</h2>
          <button class="btn btn-ghost btn-sm" data-action="back_hub">← Back</button>
        </div>
        <div class="list-scroll">
          <div class="panel">
            <h3 class="panel-title">Clans</h3>
            <div class="soldier-grid">
              ${this.config.clans.map(c => `
                <div class="soldier-card">
                  <h3>${escapeHtml(c.displayName)}</h3>
                  <div class="meta">${escapeHtml(c.description)}</div>
                </div>
              `).join('')}
            </div>
          </div>
          <div class="panel">
            <h3 class="panel-title">Unit Archetypes</h3>
            <div class="soldier-grid">
              ${this.config.units.map(u => `
                <div class="soldier-card">
                  <h3>${escapeHtml(u.displayName)}</h3>
                  <div class="meta">Role: ${escapeHtml(u.role)} · ${u.footprint.w}x${u.footprint.h}</div>
                  <div class="meta">HP ${u.hp} · DMG ${u.damage} · RNG ${u.range}</div>
                  <div class="meta">Cost ${u.cost}★</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
    this.bindActions({ back_hub: () => this.navigate('main_hub') });
    this.drawCampBackground();
  }

  /* ---------------- Rankings ---------------- */

  private renderRankings(): void {
    const me = { rank: 6415, name: 'Commander', points: 724 };
    this.screenRoot.innerHTML = `
      <div class="list-layout">
        <div class="deploy-topbar">
          <h2 class="panel-title" style="margin:0;font-size:16px">Rankings</h2>
          <button class="btn btn-ghost btn-sm" data-action="back_hub">← Back</button>
        </div>
        <div class="list-scroll">
          <div class="panel">
            <h3 class="panel-title">Top Players</h3>
            ${this.rankingData.map(r => `
              <div class="rank-row"><b>#${r.rank}</b><span>${escapeHtml(r.name)}</span><b>${r.points}</b></div>
            `).join('')}
          </div>
          <div class="panel">
            <h3 class="panel-title">Your Rank</h3>
            <div class="rank-row me"><b>#${me.rank}</b><span>${escapeHtml(me.name)}</span><b>${me.points}</b></div>
          </div>
        </div>
      </div>
    `;
    this.bindActions({ back_hub: () => this.navigate('main_hub') });
    this.drawCampBackground();
  }

  /* ---------------- Offers ---------------- */

  private renderOffers(): void {
    this.screenRoot.innerHTML = `
      <div class="list-layout">
        <div class="deploy-topbar">
          <h2 class="panel-title" style="margin:0;font-size:16px">Offers</h2>
          <button class="btn btn-ghost btn-sm" data-action="back_hub">← Back</button>
        </div>
        <div class="list-scroll">
          <div class="panel">
            <h3 class="panel-title">Rewarded Video</h3>
            <p class="hud-player-honor">Watch a short video to receive +150 gold. Hook is abstracted via IAdProvider and validated server-side.</p>
            <button class="btn btn-gold btn-sm" data-action="watch_video">Watch Video</button>
          </div>
          <div class="panel">
            <h3 class="panel-title">Starter Pack</h3>
            <p class="hud-player-honor">IAP hook placeholder. Real provider is wired only after server contract verification.</p>
          </div>
        </div>
      </div>
    `;
    this.bindActions({
      back_hub: () => this.navigate('main_hub'),
      watch_video: () => {
        const st = this.hud.getState();
        this.hud.setState({ gold: st.gold + 150 });
        showToast('+150 gold (server callback pending)');
      },
    });
    this.drawCampBackground();
  }

  /* ---------------- Helpers ---------------- */

  private bindActions(actions: Record<string, () => void>): void {
    this.screenRoot.querySelectorAll<HTMLElement>('[data-action]').forEach(el => {
      const key = el.dataset['action'];
      if (!key) return;
      const handler = actions[key];
      if (!handler) return;
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        handler();
      });
    });
  }
}
