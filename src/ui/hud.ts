import {
  calcRebuildPercent,
  computeMissionRank,
  formatPlayTime,
  GameState,
  getFilterLabel,
  ItemType,
  MATERIALS,
  matchesCloudFilter,
} from '../game/types';
import { getCloudCapacity, getNextTier, UPGRADE_TRACKS, UpgradeTrackId } from '../game/upgrades';
import { BlueprintManager } from '../world/blueprints';
import { BUILDING_SITES } from '../world/layout';

const COMPASS_PX_PER_DEG = 2.4;
const CARDINAL_LABELS: Record<number, { text: string; kind: 'north' | 'major' | 'inter' }> = {
  0: { text: 'N', kind: 'north' },
  45: { text: 'NE', kind: 'inter' },
  90: { text: 'E', kind: 'major' },
  135: { text: 'SE', kind: 'inter' },
  180: { text: 'S', kind: 'major' },
  225: { text: 'SW', kind: 'inter' },
  270: { text: 'W', kind: 'major' },
  315: { text: 'NW', kind: 'inter' },
};
const COMPASS_SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

interface CompassPipDef {
  id: string;
  x: number;
  z: number;
  color: string;
  el: HTMLDivElement;
  isStarship?: boolean;
}

export class HudManager {
  private readonly hudEl = document.getElementById('hud')!;
  private readonly menuEl = document.getElementById('overlay-menu')!;
  private readonly upgradeModalEl = document.getElementById('upgrade-modal')!;
  private readonly creditsEl = document.getElementById('hud-credits')!;
  private readonly modalCreditsEl = document.getElementById('modal-credits')!;
  private readonly powerEl = document.getElementById('hud-power')!;
  private readonly gridStatusEl = document.getElementById('hud-grid-status')!;
  private readonly batLabelEl = document.getElementById('hud-bat-label')!;
  private readonly batFillEl = document.getElementById('hud-bat-fill')!;
  private readonly progressEl = document.getElementById('hud-progress')!;
  private readonly buildingListEl = document.getElementById('building-list')!;
  private readonly crosshairEl = document.getElementById('crosshair')!;
  private readonly promptEl = document.getElementById('target-prompt')!;
  private readonly cloudCountEl = document.getElementById('hud-cloud-count')!;
  private readonly filterBadgeEl = document.getElementById('hud-filter-badge')!;
  private readonly cloudPillsEl = document.getElementById('cloud-pills')!;
  private readonly upgradeHintEl = document.getElementById('upgrade-hint')!;
  private readonly launchHintEl = document.getElementById('launch-hint')!;
  private readonly launchCinematicEl = document.getElementById('launch-cinematic')!;
  private readonly launchTelemetryEl = document.getElementById('launch-telemetry')!;
  private readonly launchCalloutEl = document.getElementById('launch-callout')!;
  private readonly launchSublineEl = document.getElementById('launch-subline')!;
  private readonly victoryModalEl = document.getElementById('victory-modal')!;
  private readonly victoryRankBoxEl = document.getElementById('victory-rank-box')!;
  private readonly victoryRankGradeEl = document.getElementById('victory-rank-grade')!;
  private readonly victoryRankTitleEl = document.getElementById('victory-rank-title')!;
  private readonly victoryStatsGridEl = document.getElementById('victory-stats-grid')!;
  private readonly victoryStatusHintEl = document.getElementById('victory-status-hint')!;
  private readonly menuVictoryBtn = document.getElementById('menu-victory-btn') as HTMLButtonElement;
  private readonly upgradeGridEl = document.getElementById('upgrade-grid')!;
  private readonly toastContainerEl = document.getElementById('toast-container')!;
  private readonly compassViewportEl = document.getElementById('compass-viewport')!;
  private readonly compassTapeEl = document.getElementById('compass-tape')!;
  private readonly compassPipsEl = document.getElementById('compass-pips')!;
  private readonly compassReadoutEl = document.getElementById('compass-readout')!;

  private readonly compassPips: CompassPipDef[] = [];
  private lastCompassKey = '';
  private lastPromptKey = '';
  private lastCloudKey = '';
  private lastBuildingsKey = '';
  private lastStatsKey = '';
  private upgradeHintUnlocked = false;

  constructor() {
    this.initCompassTape();
  }

  private initCompassTape(): void {
    const frag = document.createDocumentFragment();
    // Build ticks from -180° to +540° (720° total) so 0°/360° wraps seamlessly with zero jump
    for (let deg = -180; deg <= 540; deg += 15) {
      const norm = ((deg % 360) + 360) % 360;
      const meta = CARDINAL_LABELS[norm];
      const tick = document.createElement('div');
      tick.className = meta ? `compass-tick ${meta.kind}` : 'compass-tick';
      tick.style.left = `${(deg + 180) * COMPASS_PX_PER_DEG}px`;

      const bar = document.createElement('div');
      bar.className = 'compass-tick-bar';
      tick.appendChild(bar);

      if (meta) {
        const lbl = document.createElement('span');
        lbl.className = 'compass-tick-label';
        lbl.textContent = meta.text;
        tick.appendChild(lbl);
      }
      frag.appendChild(tick);
    }
    this.compassTapeEl.appendChild(frag);

    // Key directional landmark pips (Hub, Battery Bank, 3 Unlockable Processors, Starship Launch)
    const pipSpecs: Array<{ id: string; x: number; z: number; color: string; isStarship?: boolean }> = [
      { id: 'hub', x: 0, z: 0, color: '#fbbf24' },
      { id: 'battery', x: BUILDING_SITES.battery_bank.x, z: BUILDING_SITES.battery_bank.z, color: '#34d399' },
      { id: 'silica', x: BUILDING_SITES.silica_press.x, z: BUILDING_SITES.silica_press.z, color: '#38bdf8' },
      { id: 'conduit', x: BUILDING_SITES.conduit_mill.x, z: BUILDING_SITES.conduit_mill.z, color: '#f97316' },
      { id: 'core_fab', x: BUILDING_SITES.core_fab.x, z: BUILDING_SITES.core_fab.z, color: '#facc15' },
      {
        id: 'starship',
        x: BUILDING_SITES.orbital_drydock.x,
        z: BUILDING_SITES.orbital_drydock.z,
        color: '#facc15',
        isStarship: true,
      },
    ];
    for (const spec of pipSpecs) {
      const el = document.createElement('div');
      el.className = spec.isStarship ? 'compass-pip starship' : 'compass-pip';
      if (spec.isStarship) {
        el.textContent = '★';
      } else {
        el.style.backgroundColor = spec.color;
        el.style.color = spec.color;
      }
      el.style.display = 'none';
      this.compassPipsEl.appendChild(el);
      this.compassPips.push({ ...spec, el });
    }
  }

  public updateCompass(
    yaw: number,
    playerX: number,
    playerZ: number,
    state: GameState
  ): void {
    // PlayerController forward = (-sin(yaw), 0, -cos(yaw)) -> North is -Z (yaw=0), East is +X (yaw=-PI/2)
    const headingDeg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
    const width = this.compassViewportEl.clientWidth || 320;
    const halfW = width * 0.5;
    const roundedHeading = Math.round(headingDeg * 4) / 4;
    const outpostComplete =
      state.totalBricksNeeded > 0 && state.totalBricksPlaced >= state.totalBricksNeeded;
    const readyStarship = outpostComplete && !state.victoryAchieved;

    const compassKey = `${roundedHeading}|${Math.round(playerX)}|${Math.round(playerZ)}|${width}|${state.batteryOnline ? 1 : 0}|${readyStarship ? 1 : 0}`;
    if (compassKey === this.lastCompassKey) return;
    this.lastCompassKey = compassKey;

    const offsetPx = halfW - (headingDeg + 180) * COMPASS_PX_PER_DEG;
    this.compassTapeEl.style.transform = `translate3d(${offsetPx.toFixed(1)}px, 0, 0)`;

    const degInt = Math.round(headingDeg) % 360;
    const sector = COMPASS_SECTORS[Math.floor(((headingDeg + 22.5) % 360) / 45)];
    this.compassReadoutEl.textContent = `${sector} • ${String(degInt).padStart(3, '0')}°`;

    const maxVisibleDeg = halfW / COMPASS_PX_PER_DEG - 4;
    for (const pip of this.compassPips) {
      let show = true;
      if (pip.id === 'hub') {
        show = Math.hypot(playerX - pip.x, playerZ - pip.z) > 12;
      } else if (pip.id === 'battery') {
        show = !state.batteryOnline;
      } else if (pip.id === 'starship') {
        show = readyStarship;
      }

      if (!show) {
        pip.el.style.display = 'none';
        continue;
      }

      const bearingDeg = ((Math.atan2(pip.x - playerX, -(pip.z - playerZ)) * 180) / Math.PI + 360) % 360;
      const delta = ((bearingDeg - headingDeg + 540) % 360) - 180;

      if (pip.isStarship) {
        // Clamp golden Starship launch star to compass edges so player always sees which way to turn
        const clamped = Math.max(-maxVisibleDeg, Math.min(maxVisibleDeg, delta));
        pip.el.style.display = 'block';
        pip.el.style.left = `${(halfW + clamped * COMPASS_PX_PER_DEG).toFixed(1)}px`;
      } else if (Math.abs(delta) <= maxVisibleDeg) {
        pip.el.style.display = 'block';
        pip.el.style.left = `${(halfW + delta * COMPASS_PX_PER_DEG).toFixed(1)}px`;
      } else {
        pip.el.style.display = 'none';
      }
    }
  }

  public setMenuVisible(visible: boolean): void {
    this.menuEl.classList.toggle('hidden', !visible);
    this.hudEl.classList.toggle('hidden', visible);
  }

  public isMenuVisible(): boolean {
    return !this.menuEl.classList.contains('hidden');
  }

  public isUpgradeModalOpen(): boolean {
    return !this.upgradeModalEl.classList.contains('hidden');
  }

  public setLaunchCinematicVisible(visible: boolean): void {
    this.launchCinematicEl.classList.toggle('hidden', !visible);
    if (visible) {
      this.hudEl.classList.add('hidden');
      this.menuEl.classList.add('hidden');
      this.upgradeModalEl.classList.add('hidden');
      this.victoryModalEl.classList.add('hidden');
    }
  }

  public updateLaunchCinematicText(callout: string, subline: string, telemetry?: string): void {
    if (this.launchCalloutEl.textContent !== callout) {
      this.launchCalloutEl.textContent = callout;
    }
    if (this.launchSublineEl.textContent !== subline) {
      this.launchSublineEl.textContent = subline;
    }
    if (telemetry !== undefined && this.launchTelemetryEl.textContent !== telemetry) {
      this.launchTelemetryEl.textContent = telemetry;
    }
  }

  public isVictoryModalOpen(): boolean {
    return !this.victoryModalEl.classList.contains('hidden');
  }

  public setVictoryModalOpen(
    open: boolean,
    stats?: {
      completedSec: number;
      structuresOnline: number;
      structuresTotal: number;
      blocksPlaced: number;
      powerGen: number;
      totalCreditsEarned: number;
      upgradeLevels: number;
      droneCount: number;
    }
  ): void {
    this.victoryModalEl.classList.toggle('hidden', !open);
    if (open) {
      this.hudEl.classList.add('hidden');
      this.menuEl.classList.add('hidden');
      this.upgradeModalEl.classList.add('hidden');
      this.launchCinematicEl.classList.add('hidden');
      if (stats) {
        const rank = computeMissionRank(stats.completedSec, stats.upgradeLevels);
        this.victoryRankGradeEl.textContent = rank.grade;
        this.victoryRankGradeEl.style.color = rank.accent;
        this.victoryRankTitleEl.textContent = rank.title;
        this.victoryRankBoxEl.style.borderColor = rank.accent;

        const timeText = formatPlayTime(stats.completedSec);
        this.victoryStatsGridEl.innerHTML = `
          <div class="vstat-card">
            <span class="vstat-label">COMPLETION TIME</span>
            <span class="vstat-val" style="color:${rank.accent}">${timeText}</span>
            <span class="vstat-sub">Active mission time</span>
          </div>
          <div class="vstat-card">
            <span class="vstat-label">OUTPOST REBUILT</span>
            <span class="vstat-val">${stats.structuresOnline} / ${stats.structuresTotal}</span>
            <span class="vstat-sub">${stats.blocksPlaced} blocks snapped</span>
          </div>
          <div class="vstat-card">
            <span class="vstat-label">GRID GENERATION</span>
            <span class="vstat-val">${stats.powerGen} MW</span>
            <span class="vstat-sub">Solar + Fusion Online</span>
          </div>
          <div class="vstat-card">
            <span class="vstat-label">CREDITS EARNED</span>
            <span class="vstat-val">${Math.floor(stats.totalCreditsEarned).toLocaleString()}</span>
            <span class="vstat-sub">Cumulative salvage revenue</span>
          </div>
          <div class="vstat-card">
            <span class="vstat-label">SUIT UPGRADES</span>
            <span class="vstat-val">${stats.upgradeLevels} / 20</span>
            <span class="vstat-sub">5 tech tracks</span>
          </div>
          <div class="vstat-card">
            <span class="vstat-label">AUTOMATION FLEET</span>
            <span class="vstat-val">${stats.droneCount} Drones</span>
            <span class="vstat-sub">4 Launchers • 4 Extractors</span>
          </div>
        `;
      }
    }
  }

  public setVictoryStatusHint(text: string): void {
    this.victoryStatusHintEl.textContent = text;
  }

  public setSandboxUnlocked(unlocked: boolean): void {
    this.launchHintEl.classList.toggle('hidden', !unlocked);
    this.menuVictoryBtn.classList.toggle('hidden', !unlocked);
  }

  public setUpgradeModalOpen(open: boolean, state: GameState, onBuy: (track: UpgradeTrackId) => void): void {
    this.upgradeModalEl.classList.toggle('hidden', !open);
    if (open) {
      this.renderUpgrades(state, onBuy);
    }
  }

  public renderUpgrades(state: GameState, onBuy: (track: UpgradeTrackId) => void): void {
    this.modalCreditsEl.textContent = String(Math.floor(state.credits));
    this.upgradeGridEl.innerHTML = '';

    for (const track of UPGRADE_TRACKS) {
      const lvl = state.upgrades[track.id];
      const current = track.tiers[lvl - 1];
      const next = getNextTier(track.id, lvl);

      const card = document.createElement('div');
      card.className = 'upg-track';

      const top = document.createElement('div');
      top.innerHTML = `
        <div class="upg-track-head">
          <span class="upg-title">${track.title}</span>
          <span class="upg-lvl">LV ${lvl} / ${track.tiers.length}</span>
        </div>
        <div class="upg-desc" style="margin-top:6px;"><strong>${current.name}:</strong> ${current.summary}</div>
      `;

      const bottom = document.createElement('div');
      if (next) {
        const nextInfo = document.createElement('div');
        nextInfo.className = 'upg-next';
        nextInfo.style.marginBottom = '10px';
        nextInfo.textContent = `Next → ${next.name}: ${next.summary}`;
        bottom.appendChild(nextInfo);

        const btn = document.createElement('button');
        btn.className = 'upg-buy-btn';
        btn.disabled = state.credits < next.cost;
        btn.textContent = `UPGRADE (${next.cost} CR)`;
        btn.onclick = () => onBuy(track.id);
        bottom.appendChild(btn);
      } else {
        const btn = document.createElement('button');
        btn.className = 'upg-buy-btn';
        btn.disabled = true;
        btn.textContent = 'MAX LEVEL REACHED';
        bottom.appendChild(btn);
      }

      card.appendChild(top);
      card.appendChild(bottom);
      this.upgradeGridEl.appendChild(card);
    }
  }

  public showToast(message: string): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    this.toastContainerEl.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 4200);
  }

  public setCrosshairMode(mode: 'idle' | 'beam' | 'build' | 'blocked' | 'vacuum'): void {
    this.crosshairEl.className = `crosshair mode-${mode}`;
  }

  public setTargetPrompt(title: string | null, sub = '', warn = false): void {
    if (!title) {
      if (this.lastPromptKey !== '') {
        this.promptEl.classList.add('hidden');
        this.lastPromptKey = '';
      }
      return;
    }
    const html = sub ? `${title}<span class="sub">${sub}</span>` : title;
    const cacheKey = `${warn ? '1' : '0'}|${html}`;
    if (cacheKey !== this.lastPromptKey) {
      this.promptEl.innerHTML = html;
      this.promptEl.classList.toggle('warn', warn);
      this.promptEl.classList.remove('hidden');
      this.lastPromptKey = cacheKey;
    }
  }

  public updateStats(
    state: GameState,
    cloudCounts: Record<ItemType, number>,
    blueprints: BlueprintManager
  ): void {
    const creditsInt = Math.floor(state.credits);
    const pct = calcRebuildPercent(state.totalBricksPlaced, state.totalBricksNeeded);
    const effPct = Math.round(state.gridEfficiency * 100);
    const batPct = state.batteryOnline
      ? Math.round((state.batteryCharge / Math.max(1, state.batteryMax)) * 100)
      : -1;

    const statsKey = `${creditsInt}|${state.powerGen}|${state.powerLoad}|${state.gridStatus}|${effPct}|${batPct}|${pct}`;
    if (statsKey !== this.lastStatsKey) {
      this.lastStatsKey = statsKey;
      this.creditsEl.textContent = String(creditsInt);
      this.powerEl.textContent = `${state.powerGen} / ${state.powerLoad} MW`;
      this.powerEl.className =
        state.gridStatus === 'overclock'
          ? 'value cyan'
          : state.gridStatus === 'nominal'
            ? 'value green'
            : state.gridStatus === 'draining'
              ? 'value amber'
              : 'value red';

      this.gridStatusEl.className = `grid-badge ${state.gridStatus}`;
      this.gridStatusEl.textContent =
        state.gridStatus === 'overclock'
          ? `${effPct}% OVERCLOCK`
          : state.gridStatus === 'draining'
            ? 'BAT DRAINING'
            : state.gridStatus === 'throttled'
              ? `${effPct}% LOW PWR`
              : '100% NOMINAL';

      if (batPct < 0) {
        this.batLabelEl.textContent = 'NO BATTERY';
        this.batFillEl.style.width = '0%';
      } else {
        this.batLabelEl.textContent = `BAT ${batPct}%`;
        this.batFillEl.style.width = `${batPct}%`;
        this.batFillEl.style.backgroundColor =
          batPct > 45 ? '#34d399' : batPct > 15 ? '#fbbf24' : '#f87171';
      }
      this.progressEl.textContent = `${pct}%`;
    }

    const cap = getCloudCapacity(state.upgrades.cloud);
    const totalCarry =
      cloudCounts.scrap +
      cloudCounts.silica +
      cloudCounts.copper +
      cloudCounts.auric +
      cloudCounts.hull +
      cloudCounts.glass +
      cloudCounts.conduit +
      cloudCounts.gold;

    const f = state.cloudFilter;
    const cloudKey = `${f}|${totalCarry}/${cap}|${cloudCounts.scrap}-${cloudCounts.silica}-${cloudCounts.copper}-${cloudCounts.auric}-${cloudCounts.hull}-${cloudCounts.glass}-${cloudCounts.conduit}-${cloudCounts.gold}`;
    if (cloudKey !== this.lastCloudKey) {
      this.lastCloudKey = cloudKey;
      this.cloudCountEl.textContent = `${totalCarry} / ${cap}`;

      this.filterBadgeEl.textContent = `MAG-FILTER: ${getFilterLabel(f)}`;
      const isRawFilter = f === 'raw' || (f !== 'all' && f !== 'blocks' && !MATERIALS[f].isBlock);
      const isBlocksFilter = f === 'blocks' || (f !== 'all' && f !== 'raw' && MATERIALS[f].isBlock);
      this.filterBadgeEl.className = isRawFilter
        ? 'filter-badge raw-mode'
        : isBlocksFilter
          ? 'filter-badge blocks-mode'
          : 'filter-badge';

      const rawTypes: ItemType[] = ['scrap', 'silica', 'copper', 'auric'];
      const blockTypes: ItemType[] = ['hull', 'glass', 'conduit', 'gold'];

      const renderPill = (t: ItemType, idx: number): string => {
        const meta = MATERIALS[t];
        const val = cloudCounts[t];
        const allowed = matchesCloudFilter(t, f);
        const pinned = f === t;
        const cls = `mat-pill${pinned ? ' active-filter' : ''}${!allowed ? ' filtered-out' : ''}`;
        return `<span class="${cls}" style="opacity:${val > 0 || pinned ? 1 : 0.48}"><span style="font-size:9px;color:#64748b">${idx}</span><span class="mat-dot" style="background:${meta.cssColor}"></span>${meta.shortLabel} ${val}</span>`;
      };

      const rawHtml = rawTypes.map((t, i) => renderPill(t, i + 1)).join('');
      const blockHtml = blockTypes.map((t, i) => renderPill(t, i + 5)).join('');
      this.cloudPillsEl.innerHTML = `${rawHtml}<span class="pill-sep"></span>${blockHtml}`;
    }

    if (state.batteryOnline && !this.upgradeHintUnlocked) {
      this.upgradeHintUnlocked = true;
      this.upgradeHintEl.classList.remove('dimmed');
      this.upgradeHintEl.innerHTML = '<kbd>TAB</kbd> Upgrades';
    }

    // Collapse completed buildings into a summary header so active targets stay visible without scrolling
    const bKey =
      `${state.victoryAchieved ? '1' : '0'}|` +
      blueprints.buildings
        .map((b) => {
          const p = blueprints.getBuildingProgress(b);
          return `${b.id}:${p.placed}/${p.total}`;
        })
        .join('|');
    if (bKey !== this.lastBuildingsKey) {
      this.lastBuildingsKey = bKey;
      const doneCount = blueprints.buildings.filter((b) => b.completed).length;
      const totalCount = blueprints.buildings.length;
      const active = blueprints.buildings.filter((b) => !b.completed);

      const summaryHtml =
        doneCount > 0
          ? `<div class="bldg-row" style="margin-bottom:4px;padding-bottom:5px;border-bottom:1px solid rgba(52,211,153,0.22);">
              <div class="bldg-row-top">
                <span class="bldg-name done">✓ ${doneCount} / ${totalCount} ONLINE</span>
                <span class="bldg-pct">${pct}%</span>
              </div>
            </div>`
          : '';

      if (active.length === 0) {
        const finaleLine = state.victoryAchieved
          ? '<span class="bldg-name done">✓ SECTOR 04 RECLAIMED! [L] REPLAY</span>'
          : '<span class="bldg-name" style="color:#facc15;">★ VISIT STARSHIP TO LAUNCH [E]</span>';
        this.buildingListEl.innerHTML = `${summaryHtml}<div class="bldg-row">${finaleLine}</div>`;
      } else {
        // Show in-progress builds first, then remaining builds cleanly compacted
        const sortedActive = [...active].sort((a, b2) => {
          const pa = blueprints.getBuildingProgress(a).placed;
          const pb = blueprints.getBuildingProgress(b2).placed;
          if ((pa > 0) !== (pb > 0)) return pa > 0 ? -1 : 1;
          return 0;
        });
        const maxVisible = 11;
        const shown = sortedActive.slice(0, maxVisible);
        const hiddenCount = sortedActive.length - shown.length;

        const rowsHtml = shown
          .map((b) => {
            const { placed, total } = blueprints.getBuildingProgress(b);
            const bpct = Math.round((placed / total) * 100);
            return `
              <div class="bldg-row">
                <div class="bldg-row-top">
                  <span class="bldg-name">${b.name}</span>
                  <span class="bldg-pct">${placed}/${total}</span>
                </div>
                <div class="bldg-bar">
                  <div class="bldg-bar-fill" style="width:${bpct}%"></div>
                </div>
              </div>
            `;
          })
          .join('');

        const moreHtml =
          hiddenCount > 0
            ? `<div class="bldg-pct" style="text-align:center;margin-top:2px;">+ ${hiddenCount} more outer sites (follow guide beacons)</div>`
            : '';

        this.buildingListEl.innerHTML = `${summaryHtml}${rowsHtml}${moreHtml}`;
      }
    }
  }
}
