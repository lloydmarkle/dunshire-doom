import { Vector2 } from "three";
import { SoundIndex, StateIndex } from "../doom-things-info";
import type { PlayerInventory, PlayerMapObject } from "../map-object";
import { createSprite, stateMachine, type SpriteState } from "../sprite";
import { weaponActions, weaponBottom } from "./weapons";
import { propagateSound } from "./monsters";
import type { MessageId } from "../wad/game-definitions";

export type WeaponName =
    'chainsaw' | 'fist' | 'pistol' | 'super shotgun' | 'shotgun' | 'chaingun' | 'rocket launcher' | 'plasma rifle' | 'bfg';
export interface InventoryWeapon {
    keynum: number;
    name: WeaponName;
    pickupMessage?: MessageId;
    fn: () => PlayerWeapon;
}

const weaponStateMachine = (player: PlayerMapObject, weapon: PlayerWeapon) => {
    const sm = stateMachine((ws: SpriteState, stateIndex: StateIndex, ticOffset = 0) => {
        do {
            ws.stateIndex = stateIndex;
            if (stateIndex === StateIndex.S_NULL) {
                return;
            }
            let state = player.states[stateIndex];
            ws.stateTics = state.tics;
            weaponActions[state.action]?.(player, weapon);
            stateIndex = state.nextState;
        } while (!ws.stateTics)
        if (ticOffset) {
            ws.stateTics = Math.max(0, ws.stateTics + ticOffset);
        }
    });

    const sprite = createSprite();
    const ws = {
        states: player.states,
        stateIndex: StateIndex.S_NULL,
        stateTics: 0,
        set: (idx: StateIndex, ticOffset = 0) => sm.set(ws, idx, ticOffset),
        sprite: () => ws.stateIndex === StateIndex.S_NULL ? null : sm.sprite(ws, sprite),
        tick: () => sm.tick(ws),
    }
    return ws;
}

// TODO: these are not implemented (yet)
export enum MBFWeaponFlags {
    NOTHRUST = 1, // weapon won't push enemies
    SILENT = 2, // weapon won't alert enemies
    NOAUTOFIRE = 4, // weapon won't autofire in A_WeaponReady
    FLEEMELEE = 8, // weapon causes monsters to backpedal if player gets close and MBF settings enable that
    AUTOSWITCHFROM = 16, // change away from this weapon if ammo for a better one is found (like it happens with fist in DOOM)
    NOAUTOSWITCHTO = 32, // cannot be automatically switched to
}

export class PlayerWeapon {
    private player: PlayerMapObject;
    flashSM: ReturnType<typeof weaponStateMachine>;
    stateSM: ReturnType<typeof weaponStateMachine>;
    readonly position = new Vector2(0, weaponBottom);

    constructor(
        readonly name: WeaponName,
        readonly ammoType: keyof PlayerInventory['ammo'] | 'none',
        readonly ammoPerShot: number,
        readonly upState: StateIndex,
        readonly downState: StateIndex,
        readonly readyState: StateIndex,
        readonly attackState: StateIndex,
        readonly flashState: StateIndex,
        readonly mbfBits: number = 0,
    ) {}

    tick() {
        this.stateSM.tick();
        this.flashSM.tick();
        this.player.map.events.emit('weapon-sprite', this.stateSM.sprite(), this.flashSM.sprite());
    }

    activate(player: PlayerMapObject) {
        this.player = player;
        this.player.refire = false;
        this.stateSM = weaponStateMachine(this.player, this);
        this.flashSM = weaponStateMachine(this.player, this);
        this.stateSM.set(this.upState);

        if (this.name === 'chainsaw') {
            player.map.game.playSound(SoundIndex.sfx_sawup, player);
        }
    }
    deactivate() { this.stateSM.set(this.downState); }
    ready() { this.stateSM.set(this.readyState); }
    flash(offset = 0) { this.flashSM.set(this.flashState + offset); }
    fire() {
        if (this.player.nextWeapon) {
            // once weapon is down, nextWeapon will be activated
            this.deactivate();
            return;
        }

        if (this.ammoType === 'none' || this.player.inventory.val.ammo[this.ammoType].amount >= this.ammoPerShot) {
            this.player.setState(StateIndex.S_PLAY_ATK1);
            this.stateSM.set(this.attackState);
            propagateSound(this.player);
        } else {
            chooseNewWeapon(this.player)
        }
    }
}

function chooseNewWeapon(player: PlayerMapObject) {
    const ammo = player.inventory.val.ammo;
    const [ chainsaw, fist, pistol, shotgun, superShotgun, chaingun, rocketLauncher, plasma, bfg ] = player.inventory.val.weapons;
    player.nextWeapon =
        (plasma && ammo.cells.amount) ? plasma :
        (superShotgun && ammo.shells.amount >= superShotgun.fn().ammoPerShot) ? superShotgun :
        (chaingun && ammo.bullets.amount) ? chaingun :
        (shotgun && ammo.shells.amount) ? shotgun :
        (pistol && ammo.bullets.amount) ? pistol :
        (chainsaw) ? chainsaw :
        (rocketLauncher && ammo.rockets.amount) ? rocketLauncher :
        (bfg && ammo.cells.amount >= bfg.fn().ammoPerShot) ? bfg :
        fist; // good ol' rock, nothing beats that!
}

export const allWeapons: InventoryWeapon[] = [
    {
        name: 'fist',
        keynum: 1,
        fn: () => new PlayerWeapon('fist', 'none', 0, StateIndex.S_PUNCHUP, StateIndex.S_PUNCHDOWN, StateIndex.S_PUNCH, StateIndex.S_PUNCH1, StateIndex.S_NULL),
    },
    {
        name: 'chainsaw',
        keynum: 1,
        pickupMessage: 'GOTCHAINSAW',
        fn: () => new PlayerWeapon('chainsaw', 'none', 0, StateIndex.S_SAWUP, StateIndex.S_SAWDOWN, StateIndex.S_SAW, StateIndex.S_SAW1, StateIndex.S_NULL),
    },
    {
        name: 'pistol',
        keynum: 2,
        fn: () => new PlayerWeapon('pistol', 'bullets', 1, StateIndex.S_PISTOLUP, StateIndex.S_PISTOLDOWN, StateIndex.S_PISTOL, StateIndex.S_PISTOL1, StateIndex.S_PISTOLFLASH),
    },
    {
        name: 'shotgun',
        keynum: 3,
        pickupMessage: 'GOTSHOTGUN',
        fn: () => new PlayerWeapon('shotgun', 'shells', 1, StateIndex.S_SGUNUP, StateIndex.S_SGUNDOWN, StateIndex.S_SGUN, StateIndex.S_SGUN1, StateIndex.S_SGUNFLASH1),
    },
    {
        name: 'super shotgun',
        keynum: 3,
        pickupMessage: 'GOTSHOTGUN2',
        fn: () => new PlayerWeapon('super shotgun', 'shells', 2, StateIndex.S_DSGUNUP, StateIndex.S_DSGUNDOWN, StateIndex.S_DSGUN, StateIndex.S_DSGUN1, StateIndex.S_DSGUNFLASH1),
    },
    {
        name: 'chaingun',
        keynum: 4,
        pickupMessage: 'GOTCHAINGUN',
        fn: () => new PlayerWeapon('chaingun', 'bullets', 1, StateIndex.S_CHAINUP, StateIndex.S_CHAINDOWN, StateIndex.S_CHAIN, StateIndex.S_CHAIN1, StateIndex.S_CHAINFLASH1),
    },
    {
        name: 'rocket launcher',
        keynum: 5,
        pickupMessage: 'GOTLAUNCHER',
        fn: () => new PlayerWeapon('rocket launcher', 'rockets', 1, StateIndex.S_MISSILEUP, StateIndex.S_MISSILEDOWN, StateIndex.S_MISSILE, StateIndex.S_MISSILE1, StateIndex.S_MISSILEFLASH1),
    },
    {
        name: 'plasma rifle',
        keynum: 6,
        pickupMessage: 'GOTPLASMA',
        fn: () => new PlayerWeapon('plasma rifle', 'cells', 1, StateIndex.S_PLASMAUP, StateIndex.S_PLASMADOWN, StateIndex.S_PLASMA, StateIndex.S_PLASMA1, StateIndex.S_PLASMAFLASH1),
    },
    {
        name: 'bfg',
        keynum: 7,
        pickupMessage: 'GOTBFG9000',
        fn: () => new PlayerWeapon('bfg', 'cells', 40, StateIndex.S_BFGUP, StateIndex.S_BFGDOWN, StateIndex.S_BFG, StateIndex.S_BFG1, StateIndex.S_BFGFLASH1),
    },
];