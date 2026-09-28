import { ActionIndex, createMapObjectInfo, createState, mapObjectInfo as defaultMapObjectInfo, states as defaultStates, MapObjectIndex, MFFlags, SpriteNames } from "../doom-things-info";
import type { ThingSpec } from "../things";
import { allWeapons as defaultWeapons, MBFWeaponFlags, PlayerWeapon } from "../things/weapon-defs";
import type { DoomWad } from "./doomwad";
import { strings as dataStrings } from "./strings-data";
import { strings as englishStrings } from './strings-english';

export type MessageId = keyof typeof englishStrings;

type ArmorClass = 1 | 2;
const defaultMiscSettings = {
    initialHealth: 100,
    maxHealth: 200,
    maxArmor: 200,
    greenArmorClass: 1  as ArmorClass,
    blueArmorClass: 2  as ArmorClass,
    maxSoulsphere: 200,
    soulsphereHealth: 100,
    megasphereHealth: 200,
    invlunHealth: 100,
    idfaArmor: 200,
    idfaArmorClass: 2 as ArmorClass,
    idkfaArmor: 200,
    idkfaArmorClass: 2 as ArmorClass,
    monstersInfight: true,
}

const defaultAmmoTypes = {
    bullets: { initial: 50, pickup: 10, max: 200 },
    shells: { initial: 0, pickup: 4, max: 50 },
    rockets: { initial: 0, pickup: 1, max: 50 },
    cells: { initial: 0, pickup: 20, max: 300 },
};

// Doom1 (copied from g_game.c)
const defaultPartTimes1 = [
    [30,75,120,90,165,180,180,30,165],
    [90,90,90,120,90,360,240,30,170],
    [90,45,90,150,90,90,165,30,135],
    [165,255,135,150,180,390,135,360,180],
];
// Doom2 (and plutonia/tnt)
const defaultPartTimes2 = [
    30,90,120,120,90,150,120,120,270,90,	//  1-10
    210,150,150,150,210,150,420,150,210,150,	// 11-20
    240,150,180,150,150,300,330,420,300,180,	// 21-30
    120,30					// 31-32
];

export type GameDefinition = ReturnType<typeof loadGameDefinitions>;
export function loadGameDefinitions(wad: DoomWad) {
    let states = defaultStates.map(e => ({ ...e }));
    let info = defaultMapObjectInfo.map(e => ({ ...e }));
    let weapons = defaultWeapons.map(e => ({ ...e }));
    let ammo = { ...defaultAmmoTypes };
    Object.keys(ammo).forEach(k => ammo[k] = { ...ammo[k] });
    let text = { ...englishStrings, ...dataStrings };
    let specCache: { [key in MapObjectIndex]?: ThingSpec } = {};
    let misc = { ...defaultMiscSettings };
    let pars = {
        'doom1': [...defaultPartTimes1.map(p => [...p])],
        'doom2': [...defaultPartTimes2],
    };

    const defs = { states, info, weapons, ammo, text, pars, misc, specCache };
    const dehacked = wad.optionalLump('DEHACKED');
    if (dehacked) {
        applyDehacked(dehacked.data, defs);
    }
    return defs;
}

type RemoveFirst<T extends unknown[]> = T extends [infer _First, ...infer R] ? R : T;
function applyDehacked(data: Uint8Array, gameDef: GameDefinition) {
    let lcActions = new Map(Object.keys(ActionIndex).map(e => [e.toLowerCase(), ActionIndex[e]]));
    const lines = new TextDecoder().decode(data).split('\n')
        .filter(e => !e.startsWith('#'))
        .map(e => e.replace(/id #/i, 'id @@@'))
        .map(e => e.split('#')[0].trim())
        .map(e => e.replace(/id @@@/i, 'id #'));
    let dehackedWarnings: string[] = [];
    let i = 0;

    while (i < lines.length) {
        if (lines[i] === '[CODEPTR]') {
            applyCodePtr();
        } else if (lines[i].startsWith('Misc')) {
            applyMiscBlock();
        } else if (/text \d+ \d+/i.test(lines[i])) {
            applyTextLine();
        } else if (lines[i] === '[STRINGS]') {
            applyStringsBlock();
        } else if (lines[i] === '[PARS]') {
            applyParTimesBlock();
        } else if (lines[i].toLowerCase().startsWith('ammo')) {
            applyAmmoBlock();
        } else if (lines[i].toLowerCase().startsWith('weapon')) {
            applyWeaponBlock();
        } else if (lines[i].toLowerCase().startsWith('pointer')) {
            applyFramePointer();
        } else if (lines[i].toLowerCase().startsWith('frame')) {
            applyFrameBlock();
        } else if (lines[i].toLowerCase().startsWith('thing')) {
            applyThingBlock();
        }
        i += 1;
    }
    if (dehackedWarnings.length) {
        console.warn('[DEHACKED]:', dehackedWarnings);
    }

    function applyMiscBlock() {
        i += 1;
        while (continueBlock()) {
            const [field, value] = fieldValueTokens();
            if (field === 'initial health') gameDef.misc.initialHealth = value;
            if (field === 'initial bullets') gameDef.ammo.bullets.initial = value;
            if (field === 'max health') gameDef.misc.maxHealth = value;
            if (field === 'max armor') gameDef.misc.maxArmor = value;
            if (field === 'green armor class') gameDef.misc.greenArmorClass = armorClass(value);
            if (field === 'blue armor class') gameDef.misc.blueArmorClass = armorClass(value);
            if (field === 'max soulsphere') gameDef.misc.maxSoulsphere = value;
            if (field === 'soulsphere health') gameDef.misc.soulsphereHealth = value;
            if (field === 'megasphere health') gameDef.misc.megasphereHealth = value;
            if (field === 'god mode health') gameDef.misc.invlunHealth = value;
            if (field === 'idfa armor') gameDef.misc.idfaArmor = value;
            if (field === 'idfa armor class') gameDef.misc.idfaArmorClass = armorClass(value);
            if (field === 'idkfa armor') gameDef.misc.idkfaArmor = value;
            if (field === 'idkfa armor class') gameDef.misc.idkfaArmorClass = armorClass(value);
            if (field === 'monsters infight') gameDef.misc.monstersInfight = value === 202 ? false : gameDef.misc.monstersInfight;
            if (field === 'bfg cells/shot') {
                const def = gameDef.weapons.find(w => w.name === 'bfg');
                const weapon = def.fn();
                const params: RemoveFirst<ConstructorParameters<typeof PlayerWeapon>> = [weapon.ammoType, weapon.ammoPerShot, weapon.upState, weapon.downState, weapon.readyState, weapon.attackState, weapon.flashState];
                params[1] = value;
                def.fn = () => new PlayerWeapon(weapon.name, ...params)
            }
            i += 1;
        }

        function armorClass(value: number) {
            return Math.min(2, Math.max(1, value)) as ArmorClass;
        }
    }

    function applyTextLine() {
        const lineRe = /text (\d+) (\d+)/i;
        const [_, matchLen, replaceLen] = (lineRe.exec(lines[i]) ?? []).map((e: string) => parseInt(e));
        if (isNaN(matchLen) || isNaN(replaceLen)) {
            // should happen but still..
            warn(`invalid text replace ${matchLen}:${replaceLen}`);
            return;
        }
        let _splitIndex = 0;

        let matcher = readString(matchLen).toLowerCase();
        // there are some strings we simply don't care about replacing
        if (matcher.includes('c:/') || matcher.includes('c:\\') || matcher.endsWith('.wad') || matcher.endsWith('.pcx') || matcher.endsWith('.dsg')) {
            return;
        }
        let replace = readString(replaceLen);

        for (const [key, text] of Object.entries(gameDef.text)) {
            if (text.toLowerCase().startsWith(matcher)) {
                gameDef.text[key] = replace;
                return;
            }
        }
        warn(`unable to replace text ${matchLen}:${replaceLen} "${matcher}"`)

        function readString(len: number) {
            let text = '';
            // keep reading lines until we hit character len
            while (text.length < len && i < lines.length) {
                if (lineRe.test(lines[i + 1])) {
                    break;
                }

                i += 1;
                const line = lines[i] + '\n';
                if (_splitIndex || text.length + line.length < len) {
                    text += line.substring(_splitIndex);
                    _splitIndex = 0;
                } else {
                    _splitIndex = len - text.length;
                    text += line.substring(0, _splitIndex);
                    i -= 1; // redo this line
                    break;
                }
            }
            return text.substring(0, len).trim();
        }
    }

    function applyStringsBlock() {
        i += 1;
        while (continueBlock()) {
            let [key, text] = readString();
            gameDef.text[key] = text.replaceAll('\\n', '\n');
            i += 1;
        }

        function readString() {
            let [key, text] = lines[i].split('=').map(e => e.trim())
            while (text.endsWith('\\')) {
                text = text.slice(0, -1);
                i += 1;
                text += lines[i].trim();
            }
            return [key, text.trim()];
        }
    }

    function applyParTimesBlock() {
        const defaultParTime = 10;
        i += 1;
        while (continueBlock()) {
            let parts = lines[i].toLowerCase().split(' ').map(e => e.trim()).filter(e => e.length);
            if (parts[0] === 'par' && parts.length === 3) {
                const mapNum = parseInt(parts[1])
                while (gameDef.pars.doom2.length < mapNum) {
                    gameDef.pars.doom2.push(defaultParTime);
                }
                gameDef.pars.doom2[mapNum] = parseInt(parts[2]);
            } else if (parts[0] === 'par' && parts.length === 4) {
                const episodeNum = parseInt(parts[1])
                while (gameDef.pars.doom1.length < episodeNum) {
                    gameDef.pars.doom1.push(new Array(9).fill(defaultParTime));
                }
                gameDef.pars.doom1[episodeNum][parseInt(parts[2])] = parseInt(parts[3]);
            } else {
                warn(`invalid par time ${parts}`)
            }
            i += 1;
        }
    }

    function applyAmmoBlock() {
        const ammoNum = parseInt(lines[i].split(' ')[1]);
        const def = [
            gameDef.ammo['bullets'],
            gameDef.ammo['shells'],
            gameDef.ammo['cells'],
            gameDef.ammo['rockets'],
        ][ammoNum];
        if (!def) {
            warn(`invalid ammo ${ammoNum}`);
            return;
        }
        while (continueBlock()) {
            const [field, value] = fieldValueTokens();
            if (field === 'max ammo') def.max = value;
            if (field === 'per ammo') def.pickup = value;
            i += 1;
        }
    }

    function applyWeaponBlock() {
        const weaponNum = parseInt(lines[i].split(' ')[1]);
        const def = [
            gameDef.weapons.find(w => w.name === 'fist'),
            gameDef.weapons.find(w => w.name === 'pistol'),
            gameDef.weapons.find(w => w.name === 'shotgun'),
            gameDef.weapons.find(w => w.name === 'chaingun'),
            gameDef.weapons.find(w => w.name === 'rocket launcher'),
            gameDef.weapons.find(w => w.name === 'plasma rifle'),
            gameDef.weapons.find(w => w.name === 'bfg'),
            gameDef.weapons.find(w => w.name === 'chainsaw'),
            gameDef.weapons.find(w => w.name === 'super shotgun'),
        ][weaponNum];
        if (!def) {
            warn(`invalid weapon number ${weaponNum}`);
            return;
        }
        const weapon = def.fn();
        const args: RemoveFirst<ConstructorParameters<typeof PlayerWeapon>> = [weapon.ammoType, weapon.ammoPerShot, weapon.upState, weapon.downState, weapon.readyState, weapon.attackState, weapon.flashState];
        while (continueBlock()) {
            const [field, value] = fieldValueTokens();
            if (field === 'ammo type') args[0] = (['bullets', 'shells', 'cells', 'rockets', args[0], 'none'][value] ?? args[0]) as typeof weapon.ammoType;
            if (field === 'deselect frame') args[3] = value;
            if (field === 'select frame') args[2] = value;
            if (field === 'bobbing frame') args[4] = value;
            if (field === 'shooting frame') args[5] = value;
            if (field === 'firing frame') args[6] = value;
            if (field === 'ammo per shot') args[1] = value;
            if (field === 'mbf21 bits') args[7] = isNaN(value) ? flags() : value;
            i += 1;
        }
        def.fn = () => new PlayerWeapon(weapon.name, ...args);

        function flags() {
            return (lines[i].split('=')[1]?.split('+').map(e => MBFWeaponFlags[e.trim().toUpperCase()]) ?? [])
               .reduce((flags, bit) => flags |= bit, 0);
        }
    }

    function applyThingBlock() {
        const thingNum = parseInt(lines[i].split(' ')[1]);
        if (isNaN(thingNum)) {
            warn(`invalid thing ${thingNum}`);
            return;
        }
        while (gameDef.info.length < thingNum) {
            gameDef.info.push(createMapObjectInfo(-1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        }
        const def = gameDef.info[thingNum - 1];
        let speed = -1;
        while (continueBlock()) {
            const [field, value] = fieldValueTokens();
            if (field === 'id #') def.doomednum = value;
            if (field === 'initial frame') def.spawnstate = value;
            if (field === 'first moving frame') def.seestate = value;
            if (field === 'injury frame') def.painstate = value;
            if (field === 'close attack frame') def.meleestate = value;
            if (field === 'far attack frame') def.missilestate = value;
            if (field === 'death frame') def.deathstate = value;
            if (field === 'exploding frame') def.xdeathstate = value;
            if (field === 'respawn frame') def.raisestate = value;
            if (field === 'hit points') def.spawnhealth = value;
            if (field === 'reaction time') def.reactiontime = value;
            if (field === 'pain chance') def.painchance = value;
            if (field === 'action sound') def.activesound = value;
            if (field === 'alert sound') def.seesound = value;
            if (field === 'attack sound') def.attacksound = value;
            if (field === 'pain sound') def.painsound = value;
            if (field === 'death sound') def.deathsound = value;
            if (field === 'speed') speed = value;
            if (field === 'width') def.radius = value >> 16;
            if (field === 'height') def.height = value >> 16;
            if (field === 'mass') def.mass = value;
            if (field === 'missile damage') def.damage = value;
            if (field === 'bits') def.flags = isNaN(value) ? flags() : value;
            // TODO: also should apply eternity engine extensions and MBF bits
            i += 1;
        }
        if (speed !== -1) {
            def.speed = def.flags & MFFlags.MF_MISSILE ? (speed >> 16) : speed;
        }

        function flags() {
            return (lines[i].split('=')[1]?.split('+').map(e => MFFlags['MF_' + e.trim().toUpperCase()]) ?? [])
               .reduce((flags, bit) => flags |= bit, 0);
        }
    }

    function applyFrameBlock() {
        const stateNum = parseInt(lines[i].split(' ')[1]);
        if (isNaN(stateNum)) {
            warn(`invalid state ${stateNum}`);
            return;
        }
        while (gameDef.states.length <= stateNum) {
            gameDef.states.push(createState(SpriteNames[0], 0, -1, 0, gameDef.states.length + 1, 0, 0));
        }
        const def = gameDef.states[stateNum];
        while (continueBlock()) {
            const [field, value] = fieldValueTokens();
            if (field === 'duration') def.tics = value;
            if (field === 'sprite number') def.spriteName = SpriteNames[value];
            if (field === 'sprite subnumber') def.frame = value;
            if (field === 'next frame') def.nextState = value;
            if (field === 'unknown 1') def.misc1 = value;
            if (field === 'unknown 2') def.misc2 = value;
            // TODO: also args1..8 and mbf 21 bits?
            i += 1;
        }
    }

    function applyFramePointer() {
        const targetFrame = parseInt((/pointer \d+ \(frame (\d+)\)/i.exec(lines[i]) ?? [])[1]);
        const sourceFrame = parseInt(lines[i + 1].split('=')[1]?.trim());
        if (isNaN(targetFrame) || isNaN(sourceFrame)) {
            warn(`invalid frame pointer ${sourceFrame}:${targetFrame}`);
            return;
        }
        // always use defaultState for action https://www.doomworld.com/forum/topic/81414-dehacked-code-pointers-confused/
        gameDef.states[targetFrame].action = defaultStates[sourceFrame].action;
        i += 1;
    }

    function applyCodePtr() {
        let [frame, stateNum, action] = tokens()
        while (frame === 'frame' && !isNaN(stateNum) && action?.length) {
            i += 1;

            if (!lcActions.get('a_' + action) && action !== 'null') {
                warn(`missing codeptr: A_${action}`);
            }
            const newAction = lcActions.get('a_' + action) ?? ActionIndex.NULL;
            if (gameDef.states[stateNum]) {
                gameDef.states[stateNum].action = newAction;
            }

            [frame, stateNum, action] = tokens();
        }

        // PD2 has a bunch of [CODEPTR] blocks but many are actually frame blocks
        function tokens(): [string, number, string] {
            let parts = lines[i + 1].split('=');
            let stateNum = parseInt(parts[0].split(' ')[1]);
            return [parts[0].split(' ')[0].trim().toLowerCase(), stateNum, parts[1]?.trim().toLowerCase()];
        }
    }

    // common functions
    function warn(msg: string) {
        dehackedWarnings.push(`${msg} at line:${i+1}`)
    }

    function continueBlock() {
        return lines[i] !== '' && i < lines.length;
    }

    function fieldValueTokens(): [string, number] {
        let parts = lines[i].split('=');
        return [parts[0].trim().toLocaleLowerCase(), parseInt(parts[1]?.trim())];
    }
}
