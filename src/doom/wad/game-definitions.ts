import { ActionIndex, createMapObjectInfo, createState, mapObjectInfo as defaultMapObjectInfo, states as defaultStates, MFFlags, SpriteNames, type MapObjectInfo, type State } from "../doom-things-info";
import type { DoomWad } from "./doomwad";

export function loadGameDefinitions(wad: DoomWad) {
    let states = defaultStates.map(e => ({ ...e }));
    let info = defaultMapObjectInfo.map(e => ({ ...e }));
    const dehacked = wad.optionalLump('DEHACKED');
    if (dehacked) {
        applyDehacked(dehacked.data, states, info);
    }
    return { states, info };
}

function applyDehacked(data: Uint8Array, states: State[], info: MapObjectInfo[]) {
    let lcActions = new Map(Object.keys(ActionIndex).map(e => [e.toLowerCase(), ActionIndex[e]]));
    const lines = new TextDecoder().decode(data).split('\n').map(e => e.trim());
    let i = 0;

    while (i < lines.length) {
        if (lines[i] === '[CODEPTR]') {
            applyCodePtr();
        } else if (lines[i].toLowerCase().startsWith('pointer')) {
            applyFramePointer();
        } else if (lines[i].toLowerCase().startsWith('frame')) {
            applyFrameBlock();
        } else if (lines[i].toLowerCase().startsWith('thing')) {
            applyThingBlock();
        }
        i += 1;
    }

    function applyThingBlock() {
        const thingNum = parseInt(lines[i].split(' ')[1]);
        if (isNaN(thingNum)) {
            return;
        }
        while (info.length < thingNum) {
            info.push(createMapObjectInfo(-1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        }
        const def = info[thingNum - 1];
        let speed = -1;
        while (lines[i] !== '') {
            const [field, value] = tokens();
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

        function tokens(): [string, number] {
            let parts = lines[i].split('=');
            return [parts[0].trim().toLocaleLowerCase(), parseInt(parts[1]?.trim())];
        }
    }

    function applyFrameBlock() {
        const stateNum = parseInt(lines[i].split(' ')[1]);
        if (isNaN(stateNum)) {
            return;
        }
        while (states.length <= stateNum) {
            states.push(createState(SpriteNames[0], 0, -1, 0, states.length + 1, 0, 0));
        }
        const state = states[stateNum];
        while (lines[i] !== '') {
            const [field, value] = tokens();
            if (field === 'duration') state.tics = value;
            if (field === 'sprite number') state.spriteName = SpriteNames[value];
            if (field === 'sprite subnumber') state.frame = value;
            if (field === 'next frame') state.nextState = value;
            if (field === 'unknown 1') state.misc1 = value;
            if (field === 'unknown 2') state.misc2 = value;
            // TODO: also args1..8 and mbf 21 bits?
            i += 1;
        }

        function tokens(): [string, number] {
            let parts = lines[i].split('=');
            return [parts[0].trim().toLocaleLowerCase(), parseInt(parts[1]?.trim())];
        }
    }

    function applyFramePointer() {
        const targetFrame = parseInt((/pointer \d+ \(frame (\d+)\)/i.exec(lines[i]) ?? [])[1]);
        const sourceFrame = parseInt(lines[i + 1].split('=')[1]?.trim());
        if (isNaN(targetFrame) || isNaN(sourceFrame)) {
            return;
        }
        // use defaultState for action https://www.doomworld.com/forum/topic/81414-dehacked-code-pointers-confused/
        states[targetFrame].action = defaultStates[sourceFrame].action;
        i += 1;
    }

    function applyCodePtr() {
        let [frame, stateNum, action] = tokens()
        while (frame === 'frame' && !isNaN(stateNum) && action?.length) {
            i += 1;

            if (!lcActions.get('a_' + action) && action !== 'null') {
                console.warn('[DEHACKED] missing codeptr: a_' + action);
            }
            const newAction = lcActions.get('a_' + action) ?? ActionIndex.NULL;
            if (states[stateNum]) {
                states[stateNum].action = newAction;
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
}
