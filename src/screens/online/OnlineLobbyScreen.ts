import '../../ui/battleLobby.css';
import { icon } from '../../ui/icons';
import { plateUrl, PLATE_LAYERS } from '../../stages/plates';
import { DanceMenu, danceMark } from '../../ui/danceMenu';
import { partyProgress, roomChoiceOpen, roomLevelOpen, roomProgress, roomStageGate } from '../../../shared/campaign';
import type { RoomPlayer, RoomState, RoomVisibility } from '../../../shared/protocol';
import { events } from '../../core/events';
import { CHARACTERS, characterById } from '../../data/characters';
import { LEVELS } from '../../data/levels';
import { STAGES } from '../../data/stages';
import { WEAPONS, weaponById } from '../../data/weapons';
import type { Game } from '../../Game';
import {
  type OnlineMatchReady,
  type OnlineState,
  OnlineSession,
} from '../../online/OnlineSession';
import { isCharacterUnlocked, ownedWeapons, unlockedCharacters } from '../../progression';
import { characterCssColor, WEAPON_CATEGORY_COLORS } from '../../ui/cardColors';
import { button, el, uiRoot } from '../../ui/dom';
import { heroFor, rememberHero } from '../../ui/heroMemory';
import { calmMotion } from '../../ui/menuKit';
import { MenuStage } from '../../ui/menuStage';
import { characterPortrait, fighterShot, photoInto, weaponPortrait } from '../../ui/portraits';
import { buildRosterGrid } from '../../ui/rosterGrid';
import { ROSTER_CAPACITY } from '../CharacterSelectScreen';
import type { Screen } from '../Screen';
import { PedestalStage } from './PedestalStage';

type LobbyView = 'browser' | 'fighter' | 'weapon' | 'waiting';

interface OnlineLobbyCallbacks {
  onBack: () => void;
  onMatch: (match: OnlineMatchReady) => void;
}

const PEDESTAL_COLORS = [0x28c7fa, 0xff5a8a, 0xffc93e, 0x9a6bff] as const;
const NICKNAME_KEY = 'bigfight_online_nickname';

/**
 * The complete online room flow. Room/player readiness comes only from the
 * server; local view state merely controls which loadout step is visible.
 */
export class OnlineLobbyScreen implements Screen {
  private root: HTMLElement | null = null;
  private stage: PedestalStage | null = null;
  /** The see-through stage the pedestals stand on, over the painted backdrop. */
  private room: MenuStage | null = null;
  private stageHost: HTMLElement | null = null;
  private game: Game | null = null;
  private state: OnlineState | null = null;
  private view: LobbyView = 'browser';
  private nickname = readNickname();
  private selectedCharacter = 'volt';
  private selectedWeapon = 'rustyPistol';
  private roomId: string | null = null;
  private notice: string | null = null;
  private toastEl: HTMLElement | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeState: (() => void) | null = null;
  private unsubscribeMatch: (() => void) | null = null;
  private reportedProgress: number | null = null;
  private renderedSignature = '';
  private dances?: DanceMenu;
  private danceSeqByPlayer = new Map<string, number>();

  constructor(
    private readonly session: OnlineSession,
    private readonly callbacks: OnlineLobbyCallbacks,
  ) {}

  enter(game: Game): void {
    this.game = game;
    this.dances = new DanceMenu(game,
      () => game.screens.top === this && this.view === 'waiting' && !!this.state?.room,
      danceId => this.session.setPlayer({ dance: true, danceId }));
    game.input.setGameplayControlsActive(false);
    // The pedestals stand on their own see-through stage, so the painted
    // backdrop shows all the way down behind them.
    this.stageHost = el('div', 'bf-online-stage');
    this.stageHost.setAttribute('aria-hidden', 'true');
    this.room = new MenuStage(this.stageHost, { calm: calmMotion(game), fov: 10, aimedOutside: true });
    this.stage = new PedestalStage(this.room.scene, calmMotion(game));
    this.stage.setVisible(false);
    this.root = uiRoot('bf-online-screen');

    this.unsubscribeState = this.session.subscribe((state) => this.receiveState(state));
    this.unsubscribeMatch = this.session.onMatch((event) => {
      if (event.type === 'ready') this.callbacks.onMatch(event.match);
    });
    this.session.connect();
    this.session.refreshRooms();
  }

  exit(_game: Game): void {
    this.dances?.dispose();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.toastEl = null;
    this.unsubscribeState?.();
    this.unsubscribeState = null;
    this.unsubscribeMatch?.();
    this.unsubscribeMatch = null;
    this.stage?.dispose();
    this.stage = null;
    this.room?.dispose();
    this.room = null;
    this.stageHost = null;
    this.root?.remove();
    this.root = null;
    this.game = null;
  }

  update(game: Game, dt: number): void {
    // A returning co-op result may bank after the host has reopened the room.
    // Also refresh a changed save from another tab before the countdown ends.
    const state = this.state;
    if (state?.connection === 'connected' && (state.room?.phase === 'lobby' || state.room?.phase === 'countdown')) {
      const progress = roomProgress(game.save.levelsBeaten);
      if (this.reportedProgress !== progress) {
        this.reportedProgress = progress;
        if ((localPlayer(state)?.levelsBeaten ?? 0) !== progress) this.session.setPlayer({ levelsBeaten: progress });
      }
    } else this.reportedProgress = null;
    const camera = this.room?.camera;
    if (!camera || this.view !== 'waiting' || !this.stage) return;
    this.room?.measure();
    this.stage.update(camera, dt);
  }

  render(): void {
    if (this.view === 'waiting') this.room?.render();
  }

  private receiveState(state: OnlineState): void {
    const previousRoomId = this.roomId;
    this.state = state;
    this.roomId = state.room?.id ?? null;
    if (this.roomId !== previousRoomId) this.reportedProgress = null;

    if (!state.room) {
      this.view = 'browser';
    } else {
      const local = localPlayer(state);
      if (local?.characterId) this.selectedCharacter = local.characterId;
      if (local?.weaponId) this.selectedWeapon = local.weaponId;
      if (state.room.id !== previousRoomId) {
        this.view = local?.characterId || state.room.phase !== 'lobby' ? 'waiting' : 'fighter';
      }
      // Race safety: someone claimed the fighter we thought we took (a
      // simultaneous PICK WEAPON the server rejected). Bounce back to the
      // roster with a friendly heads-up.
      if ((this.view === 'waiting' || this.view === 'weapon') && state.room.phase === 'lobby'
        && local && !local.ready && !local.claimed) {
        const holder = this.claimedByOthers().get(this.selectedCharacter);
        if (holder) {
          this.view = 'fighter';
          this.notice = `${holder.nickname.toUpperCase()} ${holder.ready ? 'LOCKED' : 'TOOK'} ${characterName(this.selectedCharacter)}. PICK ANOTHER FIGHTER!`;
        }
      }
      this.syncDances(state.room);
    }

    // Dances and browser listings must not interrupt someone picking a stage.
    const waiting = this.view === 'waiting' && state.room;
    const signature = JSON.stringify({
      connection: state.connection,
      rooms: state.room ? undefined : state.rooms,
      room: waiting ? {
        id: waiting.id, host: waiting.hostId, phase: waiting.phase, settings: waiting.settings,
        players: waiting.players.map(({ danceSeq, danceId, ...player }) => player),
      } : state.room,
      playerId: state.playerId,
      error: state.error,
      view: this.view,
      character: this.selectedCharacter,
      weapon: this.selectedWeapon,
      notice: this.notice,
    });
    if (signature !== this.renderedSignature) {
      this.renderedSignature = signature;
      this.renderUi();
    }
  }

  private renderUi(): void {
    const root = this.root;
    const state = this.state;
    if (!root || !state) return;
    if (this.view !== 'waiting') this.dances?.close();
    const lobby = this.view === 'waiting' && !!state.room;
    root.classList.toggle('bf-stadium', lobby);
    root.replaceChildren();

    const header = el('header', 'bf-online-header', root);
    button('BACK', () => this.back(), 'bf-online-back', header).dataset.back = '1';
    const room = state.room;
    const title = el('h1', 'bf-online-title', header);
    if (room && lobby) {
      title.append('BATTLE ');
      el('span', '', title).textContent = 'LOBBY';
      const tag = el('div', 'bf-online-room-tag', header);
      const signal = el('span', 'bf-online-' + state.connection, tag);
      signal.title = connectionCopy(state.connection);
      el('i', 'bf-online-dot', signal);
      if (state.connection !== 'connected') signal.append(signal.title);
      el('strong', '', tag).textContent = room.visibility === 'private' ? 'CODE ' + room.code : 'OPEN GAME';
      const count = el('span', 'bf-room-count', tag);
      icon('pad', '', count);
      count.append(room.players.length + ' / 4');
      count.setAttribute('aria-label', room.players.length + ' of 4 players');
    } else {
      title.textContent = room ? room.name.toUpperCase() : 'ONLINE FIGHTS';
      const chip = el('div', 'bf-online-chip bf-online-' + state.connection, header);
      el('span', 'bf-online-dot', chip);
      chip.append(connectionCopy(state.connection));
    }

    if (state.error) el('div', 'bf-online-error', root).textContent = state.error;
    else if (this.notice) el('div', 'bf-online-error bf-online-notice', root).textContent = this.notice;

    if (!room) this.renderBrowser(root, state);
    else if (this.view === 'fighter') this.renderFighter(root, room, state);
    else if (this.view === 'weapon') this.renderWeapon(root, room, state);
    else this.renderWaiting(root, room, state);

    this.syncStage();
  }

  private renderBrowser(root: HTMLElement, state: OnlineState): void {
    const main = el('main', 'bf-online-browser', root);
    const roomsPanel = el('section', 'bf-online-panel bf-online-games', main);
    roomsPanel.dataset.content = '';
    const save = this.game!.save;
    const titleRow = el('div', 'bf-online-panel-title', roomsPanel);
    el('h2', '', titleRow).textContent = 'OPEN GAMES';
    button('REFRESH', () => this.session.refreshRooms(), 'bf-online-small-button', titleRow);
    const roomList = el('div', 'bf-online-room-list', roomsPanel);
    if (state.rooms.length === 0) {
      const empty = el('div', 'bf-online-empty', roomList);
      el('strong', '', empty).textContent = state.connection === 'connected' ? 'NO OPEN GAMES YET' : 'CONNECTING TO ONLINE';
      el('span', '', empty).textContent = 'Host one and your friends can tap it here.';
    }
    for (const room of state.rooms) {
      const row = el('button', 'bf-online-room-row', roomList);
      row.type = 'button';
      el('strong', 'bf-online-room-name', row).textContent = room.name.toUpperCase();
      el('span', 'bf-online-room-count', row).textContent = `${room.playerCount} / ${room.maxPlayers}`;
      el('span', 'bf-online-room-meta', row).textContent = `${modeCopy(room.mode)} · ${stageName(room.stageId)}`;
      el('span', 'bf-online-room-join', row).textContent = 'JOIN';
      row.addEventListener('click', () => this.session.joinPublic(this.validNickname(), room.id, roomProgress(save.levelsBeaten)));
    }

    const join = el('aside', 'bf-online-panel bf-online-join', main);
    join.dataset.content = '';
    el('h2', '', join).textContent = 'JUMP IN';
    el('p', '', join).textContent = 'Pick a name, tap an open game, or start your own.';
    const nickname = el('input', 'bf-online-input', join);
    nickname.placeholder = 'YOUR NAME';
    nickname.maxLength = 12;
    nickname.autocomplete = 'name';
    nickname.value = this.nickname;
    nickname.setAttribute('aria-label', 'Your nickname');
    nickname.addEventListener('input', () => this.saveNickname(nickname.value));

    const codeRow = el('div', 'bf-online-code-row', join);
    const code = el('input', 'bf-online-input bf-online-code', codeRow);
    code.placeholder = 'ROOM CODE';
    code.maxLength = 4;
    code.autocapitalize = 'characters';
    code.setAttribute('aria-label', 'Private room code');
    const joinCode = (): void => {
      if (code.value.trim()) this.session.joinPrivate(this.validNickname(), code.value, roomProgress(save.levelsBeaten));
    };
    code.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') joinCode();
    });
    button('JOIN PRIVATE', joinCode, 'bf-online-action bf-online-secondary', codeRow);

    const roomName = el('input', 'bf-online-input', join);
    roomName.placeholder = 'GAME NAME (OPTIONAL)';
    roomName.maxLength = 24;
    roomName.setAttribute('aria-label', 'Game name');
    const hostRow = el('div', 'bf-online-host-row', join);
    const host = (visibility: RoomVisibility): void => {
      this.session.createRoom(this.validNickname(), visibility, roomName.value.trim() || undefined);
    };
    button('HOST GAME', () => host('public'), 'bf-online-action bf-online-primary', hostRow);
    button('HOST PRIVATE', () => host('private'), 'bf-online-action bf-online-secondary', hostRow);

    // Your last fighter waits under the form, ready to go.
    const hero = heroFor(save);
    const waiting = el('div', 'bf-online-join-hero', join);
    waiting.setAttribute('aria-hidden', 'true');
    const picture = el('img', 'bf-online-join-hero-shot', waiting);
    picture.alt = '';
    picture.draggable = false;
    photoInto(picture, () => fighterShot(hero.characterId, save.skins[hero.characterId], 384));
  }

  private renderFighter(root: HTMLElement, _room: RoomState, state: OnlineState): void {
    this.clampLoadoutToSave();
    const save = this.game!.save;
    const main = el('main', 'bf-online-select', root);

    // Everyone else's live pick rides its tile as a slot-colored chip; a ✓
    // chip means they CLAIMED it (weapon screen onward) — first come, first
    // served. Plain chips are just browsing; sharing a highlight is fine.
    const claims = new Map<string, { label: string; color: string; locked: boolean }[]>();
    for (const player of state.room?.players ?? []) {
      if (player.playerId === state.playerId || !player.characterId) continue;
      const list = claims.get(player.characterId) ?? [];
      list.push({
        label: player.nickname.toUpperCase().slice(0, 10),
        color: slotCssColor(player.slot),
        locked: player.claimed || player.ready,
      });
      claims.set(player.characterId, list);
    }
    const claimedBy = this.claimedByOthers();
    // Broadcast your highlight from the moment the roster shows (the other
    // players' boards mirror it live). If your last highlight got claimed
    // while you were away, quietly slide to a free fighter.
    if (claimedBy.has(this.selectedCharacter)) {
      const free = unlockedCharacters(save).find((character) => !claimedBy.has(character.id));
      if (free) this.selectedCharacter = free.id;
    }
    const local = localPlayer(state);
    if (local && local.characterId !== this.selectedCharacter && !claimedBy.has(this.selectedCharacter)) {
      this.session.setPlayer({ characterId: this.selectedCharacter, claimed: false, ready: false });
    }
    const def = characterById(this.selectedCharacter);

    // Full-screen Smash-style roster; locked fighters show as ?-silhouettes.
    buildRosterGrid(main, {
      slots: CHARACTERS.map((character) => ({
        id: character.id,
        name: character.name,
        portrait: () => characterPortrait(character.id, save.skins[character.id]),
        color: characterCssColor(character),
        locked: !isCharacterUnlocked(character, save),
        lockHint: character.unlock.type === 'level'
          ? `Beat level ${character.unlock.level} in the campaign`
          : 'Unlock in Market',
        claims: claims.get(character.id) ?? [],
        taken: claimedBy.has(character.id),
      })),
      capacity: ROSTER_CAPACITY,
      columns: 7,
      soon: 'MORE FIGHTERS COMING!',
      selectedId: this.selectedCharacter,
      onSelect: (id) => this.pickCharacter(id),
      onSelectTaken: (id) => this.showTakenToast(id),
    });

    const bar = el('div', 'bf-roster-bar', main);
    const who = el('div', 'bf-roster-who', bar);
    el('h2', 'bf-roster-name', who).textContent = def.name.toUpperCase();
    const holder = claimedBy.get(this.selectedCharacter);
    el('p', 'bf-roster-tagline', who).textContent = holder
      ? `${holder.nickname.toUpperCase()} ${holder.ready ? 'locked' : 'took'} this fighter. Pick another!`
      : def.tagline;
    const stats = el('div', 'bf-roster-stats', bar);
    this.statBar(stats, 'SPEED', def.speed / 10);
    this.statBar(stats, 'POWER', (def.power - 0.85) / 0.3);
    this.statBar(stats, 'WEIGHT', (def.weight - 80) / 40);
    this.statBar(stats, 'JUMP', (def.jumpVel - 12) / 4.5);
    el('span', 'bf-online-step', bar).textContent = 'STEP 2 OF 4';
    const next = button('PICK WEAPON ▶', () => {
      if (this.bounceIfFighterTaken()) return;
      // Advancing past the roster CLAIMS the fighter for you — from here the
      // other players can't choose it (first come, first served).
      this.session.setPlayer({ characterId: this.selectedCharacter, claimed: true, ready: false });
      this.notice = null;
      this.view = 'weapon';
      this.forceRender();
    }, 'bf-button bf-button-green bf-button-big', bar);
    next.disabled = Boolean(holder);
  }

  private renderWeapon(root: HTMLElement, _room: RoomState, _state: OnlineState): void {
    this.clampLoadoutToSave();
    const save = this.game!.save;
    const weapon = weaponById(this.selectedWeapon);
    const main = el('main', 'bf-online-select', root);

    const owned = new Set(ownedWeapons(save).map((entry) => entry.id));
    buildRosterGrid(main, {
      slots: WEAPONS.map((option) => ({
        id: option.id,
        name: option.name,
        portrait: () => weaponPortrait(option.id),
        color: WEAPON_CATEGORY_COLORS[option.category] ?? 'var(--neon-cyan)',
        locked: !owned.has(option.id),
        lockHint: 'Craft it in the Market',
      })),
      capacity: ROSTER_CAPACITY,
      columns: 7,
      soon: 'MORE WEAPONS COMING!',
      selectedId: this.selectedWeapon,
      onSelect: (id) => this.pickWeapon(id),
    });

    const bar = el('div', 'bf-roster-bar', main);
    const who = el('div', 'bf-roster-who', bar);
    el('h2', 'bf-roster-name', who).textContent = weapon.name.toUpperCase();
    el('p', 'bf-roster-tagline', who).textContent = weapon.tagline;
    el('span', 'bf-online-step', bar).textContent = 'STEP 3 OF 4';
    button('◀ FIGHTER', () => {
      this.view = 'fighter';
      this.forceRender();
    }, 'bf-button', bar);
    button('LOCK IN ▶', () => {
      if (this.bounceIfFighterTaken()) return;
      rememberHero(this.selectedCharacter, this.selectedWeapon);
      this.session.setPlayer({
        characterId: this.selectedCharacter,
        weaponId: this.selectedWeapon,
        claimed: true,
        ready: true,
      });
      this.view = 'waiting';
      // Calm motion cuts straight to the room instead of flying in.
      if (this.room && this.game && !calmMotion(this.game)) this.stage?.startFlyIn();
      this.forceRender();
    }, 'bf-button bf-button-green bf-button-big', bar);
  }

  private statBar(parent: HTMLElement, label: string, frac: number): void {
    el('span', 'bf-stat-label', parent).textContent = label;
    const track = el('div', 'bf-stat-track', parent);
    const fill = el('div', 'bf-stat-fill', track);
    fill.style.width = `${Math.round(Math.max(0.08, Math.min(1, frac)) * 100)}%`;
  }

  /** Keep online picks inside what this device's save has actually earned. */
  private clampLoadoutToSave(): void {
    const save = this.game!.save;
    const roster = unlockedCharacters(save);
    if (!roster.some((character) => character.id === this.selectedCharacter)) {
      this.selectedCharacter = roster[0]!.id;
    }
    const arsenal = ownedWeapons(save);
    if (!arsenal.some((weapon) => weapon.id === this.selectedWeapon)) {
      this.selectedWeapon = arsenal[0]!.id;
    }
  }

  private renderWaiting(root: HTMLElement, room: RoomState, state: OnlineState): void {
    const local = localPlayer(state);
    const isHost = room.hostId === state.playerId;
    const main = el('main', 'bf-online-waiting', root);
    const editable = isHost && room.phase === 'lobby';
    this.renderSettings(main, room, editable);
    const lineup = el('section', 'bf-lineup', main);
    const spots = el('div', 'bf-spots', lineup);
    const plates = el('div', 'bf-online-plates', lineup);
    const weights: number[] = [];
    for (let slot = 0; slot < 4; slot += 1) {
      const player = room.players.find(candidate => candidate.slot === slot);
      weights.push(player ? 1.55 : 1);
      const spot = el('div', 'bf-spot', spots);
      const plate = el('div', 'bf-online-player-plate', plates);
      for (const node of [spot, plate]) {
        node.style.setProperty('--slot', slotCssColor(slot));
        node.classList.toggle('is-open', !player);
      }
      plate.dataset.slot = String(slot);
      el('div', 'bf-podium', spot);
      if (!player?.characterId) {
        const shadow = el('div', 'bf-mystery', spot);
        shadow.style.backgroundPositionX = ((slot + 2) % 3) * 50 + '%';
        shadow.textContent = '?';
        shadow.setAttribute('aria-hidden', 'true');
      }
      const line = el('div', 'bf-plate-line', plate);
      const seat = el('b', 'bf-seat', line);
      seat.textContent = 'P' + (slot + 1);
      if (!player) {
        el('span', 'bf-open-label', line).textContent = 'OPEN';
        continue;
      }
      if (player.playerId === room.hostId) {
        icon('crown', '', seat);
        seat.setAttribute('aria-label', 'Player ' + (slot + 1) + ', host');
        seat.title = 'Host';
      }
      const name = el('strong', 'bf-online-plate-name', line);
      name.textContent = player.playerId === state.playerId ? 'YOU' : player.nickname.toUpperCase();
      name.title = player.nickname;
      const status = el('span', 'bf-online-ready-tag', line);
      status.classList.toggle('is-ready', player.ready && player.connected);
      status.textContent = player.connected ? (player.ready ? 'READY' : 'NOT READY') : 'OFFLINE';
      el('div', 'bf-online-plate-pick', plate).textContent = player.characterId
        ? characterName(player.characterId) + ' · ' + weaponName(player.weaponId)
        : 'CHOOSING FIGHTER';
    }
    lineup.style.setProperty('--lanes', weights.map(weight => weight + 'fr').join(' '));
    this.stage?.layout(weights);
    if (this.stageHost) spots.append(this.stageHost);

    const bottom = el('section', 'bf-online-waiting-controls', main);
    bottom.dataset.content = '';
    const moves = el('div', 'bf-lobby-moves', bottom);
    const dance = button('DANCE', () => this.dances?.perform(), 'bf-online-action bf-online-dance', moves);
    dance.prepend(danceMark('bounce'));
    const choose = button('', () => this.dances?.open(), 'bf-dance-choose', moves);
    choose.setAttribute('aria-label', 'Choose a victory dance');
    const change = button('CHANGE', () => {
      this.session.setPlayer({ claimed: false, ready: false });
      this.view = 'fighter';
      this.forceRender();
    }, 'bf-online-action bf-online-change', bottom);
    const swap = el('span', '');
    swap.innerHTML = '<svg aria-hidden="true" viewBox="0 0 32 32"><path fill="currentColor" d="M2 8h18V3l10 8-10 8v-5H2zm28 16H12v5L2 21l10-8v5h18z"/></svg>';
    change.prepend(swap);
    // A stateful check, not an action toggle: the label always describes YOU
    // ("READY?" unchecked / "READY!" checked) — never the opposite action.
    const readyBtn = button('', () => {
      if (!local?.ready && this.bounceIfFighterTaken()) return;
      this.session.setPlayer({ ready: !local?.ready });
    }, `bf-online-action bf-online-ready-toggle ${local?.ready ? 'bf-online-ready-on' : 'bf-online-primary'}`, bottom);
    const check = el('span', 'bf-ready-check', readyBtn);
    check.setAttribute('aria-hidden', 'true');
    if (local?.ready) check.textContent = '✓';
    readyBtn.append(local?.ready ? 'READY!' : 'READY?');
    readyBtn.setAttribute('aria-pressed', String(!!local?.ready));
    readyBtn.disabled = change.disabled = room.phase !== 'lobby';
    if (isHost) this.renderStart(bottom, room);
    else {
      const waiting = el('div', 'bf-online-host-message', bottom);
      icon('crown', '', waiting);
      waiting.append(room.phase === 'countdown' ? 'MATCH STARTING' : 'HOST STARTS THE MATCH');
    }
  }

  private renderSettings(parent: HTMLElement, room: RoomState, editable: boolean): void {
    const settings = el('div', 'bf-online-settings', parent);
    const { mode, stocks, stageId, levelId } = room.settings;
    const level = mode === 'coop' ? LEVELS.find(candidate => candidate.id === levelId) : null;
    const stage = STAGES.find(candidate => candidate.id === (level?.stageId ?? stageId)) ?? STAGES[0]!;
    const cleared = partyProgress(room.players);
    const venue = this.setting(settings, editable, level ? 'LEVEL' : 'STAGE',
      level ? LEVELS.map(l => [String(l.id), l.id + ' · ' + l.name.toUpperCase(), roomLevelOpen(l.id, cleared) ? undefined : l.id - 1])
        : STAGES.map(s => [s.id, s.name.toUpperCase(), roomStageGate(s.id) <= cleared ? undefined : roomStageGate(s.id)]),
      level ? String(levelId) : stageId, value => this.session.setSettings(level ? { levelId: Number(value) } : { stageId: value }));
    venue.classList.add('bf-venue');
    const scene = el('span', 'bf-venue-art', venue);
    scene.style.backgroundImage = [...PLATE_LAYERS[stage.theme]].reverse()
      .map(layer => 'url("' + plateUrl(stage.theme, layer) + '")').join(', ');
    const rules = this.setting(settings, editable, 'MODE', [
      ['ffa', 'FREE FOR ALL'], ['teams', 'TEAMS'], ['coop', 'CO-OP'],
    ], mode, value => this.session.setSettings({ mode: value as RoomState['settings']['mode'] }));
    rules.prepend(icon(mode === 'ffa' ? 'bolt' : mode === 'teams' ? 'flag' : 'sidekick'));
    const lives = this.setting(settings, editable, 'STOCKS', ['1', '2', '3', '4', '5'].map(n => [n, n]), String(stocks),
      value => this.session.setSettings({ stocks: Number(value) as RoomState['settings']['stocks'] }));
    lives.prepend(icon('heart'));
  }

  private renderStart(parent: HTMLElement, room: RoomState): void {
    const connected = room.players.filter((player) => player.connected);
    const reason = connected.length < room.players.length ? 'Player reconnecting'
      : connected.length < 2 ? 'Need one more player'
      : !roomChoiceOpen(room.settings, room.players) ? 'Locked for a player'
      : connected.some(p => !p.ready || !p.characterId) ? 'Waiting for everyone'
      : '';
    if (room.phase === 'countdown') {
      button('CANCEL START', () => this.session.cancelCountdown(), 'bf-online-action bf-online-secondary bf-online-start', parent);
    } else {
      const start = button('', () => this.session.startMatch(), 'bf-online-action bf-online-start', parent);
      el('span', '', start).textContent = 'START MATCH';
      start.disabled = !!reason;
      start.setAttribute('aria-label', 'START MATCH');
      if (reason) {
        start.prepend(icon('lock'));
        el('small', '', start).textContent = reason;
        start.title = reason;
      }
    }
  }

  private setting(
    parent: HTMLElement,
    editable: boolean,
    label: string,
    options: readonly (readonly [string, string, number?])[],
    value: string,
    onChange: (value: string) => void,
  ): HTMLElement {
    const wrap = el('div', 'bf-online-setting', parent);
    const copy = el('div', 'bf-setting-copy', wrap);
    el('span', '', copy).textContent = label;
    const chosen = el('strong', '', copy);
    chosen.textContent = options.find(([key]) => key === value)?.[1] ?? value;
    if (editable) {
      // Keep the platform picker and its keyboard and screen-reader support.
      const select = el('select', '', wrap);
      select.setAttribute('aria-label', label);
      for (const [key, text, gate] of options) {
        const option = new Option(gate === undefined ? text : text + ' · Everyone must beat level ' + gate, key);
        option.disabled = gate !== undefined;
        select.add(option);
      }
      select.value = value;
      select.addEventListener('change', () => onChange(select.value));
    }
    return wrap;
  }

  /** Quick self-dismissing popup for taps on an already-picked fighter. */
  private showTakenToast(id: string): void {
    const root = this.root;
    if (!root) return;
    const holder = this.claimedByOthers().get(id);
    events.emit('ui', { kind: 'error' });
    this.toastEl?.remove();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const toast = el('div', 'bf-online-toast', root);
    toast.textContent = holder
      ? `${holder.nickname.toUpperCase()} ALREADY PICKED ${characterName(id)}!`
      : `${characterName(id)} IS ALREADY PICKED!`;
    this.toastEl = toast;
    this.toastTimer = setTimeout(() => {
      toast.remove();
      if (this.toastEl === toast) this.toastEl = null;
    }, 1800);
  }

  private pickCharacter(id: string): void {
    if (this.selectedCharacter === id || this.claimedByOthers().has(id)) return;
    this.notice = null;
    this.selectedCharacter = id;
    this.session.setPlayer({ characterId: id, claimed: false, ready: false });
    this.forceRender();
  }

  /** charId → the opponent who CLAIMED it (took it to the weapon screen or
   * locked in). Browsing players don't claim — dupes are fine until then. */
  private claimedByOthers(): Map<string, RoomPlayer> {
    const map = new Map<string, RoomPlayer>();
    const state = this.state;
    for (const player of state?.room?.players ?? []) {
      if (player.playerId === state!.playerId || !player.characterId) continue;
      if (!player.claimed && !player.ready) continue;
      const current = map.get(player.characterId);
      if (!current || (player.ready && !current.ready)) map.set(player.characterId, player);
    }
    return map;
  }

  /** True (and bounces to the roster with a heads-up) when our current
   * fighter got claimed by someone else — the last line of defense right
   * before we'd try to claim or lock it ourselves. */
  private bounceIfFighterTaken(): boolean {
    const holder = this.claimedByOthers().get(this.selectedCharacter);
    if (!holder) return false;
    this.notice = `${holder.nickname.toUpperCase()} ${holder.ready ? 'LOCKED' : 'TOOK'} ${characterName(this.selectedCharacter)}. PICK ANOTHER FIGHTER!`;
    this.view = 'fighter';
    this.forceRender();
    return true;
  }

  private pickWeapon(id: string): void {
    if (this.selectedWeapon === id) return;
    this.selectedWeapon = id;
    this.session.setPlayer({ weaponId: id, ready: false });
    this.forceRender();
  }

  private syncStage(): void {
    const stage = this.stage;
    const state = this.state;
    if (!stage || !state) return;
    // The loadout steps are a full-screen roster board — the 3D room only
    // shows in the waiting phase, where everyone's pick stands on a pedestal.
    const visible = Boolean(state.room) && this.view === 'waiting';
    stage.setVisible(visible);
    if (!visible) return;
    for (let slot = 0; slot < 4; slot += 1) {
      const player = state.room?.players.find(candidate => candidate.slot === slot);
      stage.setFighter(slot, player?.characterId ?? null);
      stage.setWeapon(slot, player?.weaponId ?? null);
      stage.setReady(slot, !!player?.ready);
    }
  }

  private syncDances(room: RoomState): void {
    for (const player of room.players) {
      const previous = this.danceSeqByPlayer.get(player.playerId);
      if (previous !== undefined && player.danceSeq > previous) this.stage?.playDance(player.slot, player.danceId);
      this.danceSeqByPlayer.set(player.playerId, player.danceSeq);
    }
    const activeIds = new Set(room.players.map((player) => player.playerId));
    for (const id of this.danceSeqByPlayer.keys()) {
      if (!activeIds.has(id)) this.danceSeqByPlayer.delete(id);
    }
  }

  private back(): void {
    if (!this.state?.room) {
      this.callbacks.onBack();
      return;
    }
    if (this.view === 'waiting') {
      this.session.setPlayer({ ready: false });
      this.view = 'weapon';
      this.forceRender();
      return;
    }
    if (this.view === 'weapon') {
      // Back to the roster releases your claim so others can grab the fighter.
      this.session.setPlayer({ claimed: false, ready: false });
      this.view = 'fighter';
      this.forceRender();
      return;
    }
    this.session.leaveRoom();
  }

  private saveNickname(value: string): void {
    this.nickname = value;
    try {
      localStorage.setItem(NICKNAME_KEY, value);
    } catch {
      // Storage can be unavailable in private browsing; the in-memory value is enough.
    }
  }

  private validNickname(): string {
    const nickname = this.nickname.trim().replace(/\s+/g, ' ').slice(0, 12) || 'PLAYER';
    this.saveNickname(nickname);
    return nickname;
  }

  private forceRender(): void {
    this.renderedSignature = '';
    this.renderUi();
  }
}

function localPlayer(state: OnlineState): RoomPlayer | undefined {
  return state.room?.players.find((player) => player.playerId === state.playerId);
}

function slotCssColor(slot: number): string {
  return `#${(PEDESTAL_COLORS[slot] ?? PEDESTAL_COLORS[0]).toString(16).padStart(6, '0')}`;
}

function readNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function connectionCopy(connection: OnlineState['connection']): string {
  switch (connection) {
    case 'connected': return 'CONNECTED';
    case 'connecting': return 'CONNECTING';
    case 'reconnecting': return 'RECONNECTING';
    case 'closed': return 'OFFLINE';
    case 'incompatible': return 'UPDATE NEEDED';
  }
}

function modeCopy(mode: RoomState['settings']['mode']): string {
  if (mode === 'ffa') return 'FREE FOR ALL';
  if (mode === 'teams') return 'TEAMS';
  return 'CO-OP';
}

function stageName(id: string): string {
  return STAGES.find((stage) => stage.id === id)?.name.toUpperCase() ?? id.toUpperCase();
}

function characterName(id: string): string {
  return CHARACTERS.find((character) => character.id === id)?.name.toUpperCase() ?? id.toUpperCase();
}

function weaponName(id: string): string {
  return WEAPONS.find((weapon) => weapon.id === id)?.name.toUpperCase() ?? id.toUpperCase();
}
