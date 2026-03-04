import { ActionIndex, createState, mapObjectInfo as defaultMapObjectInfo, states as defaultStates, SpriteNames, type MapObjectInfo, type State } from "../doom-things-info";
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
        } else if (lines[i].toLowerCase().startsWith('frame')) {
            applyFrameBlock();
        }

        i += 1;
    }

    function applyFrameBlock() {
        const stateNum = parseInt(lines[i].split(' ')[1]);
        if (isNaN(stateNum)) {
            return;
        }
        let state = states[stateNum];
        if (!state) {
            state = states[stateNum] = createState(0, 0, 0, 0, 0, 0, 0);
        }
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

    function applyCodePtr() {
        let [frame, index, action] = tokens()
        while (frame === 'frame' && !isNaN(index) && action?.length) {
            i += 1;

            if (!lcActions.get('a_' + action) && action !== 'null') {
                console.warn('missing codeptr: a_' + action);
            }
            const newAction = lcActions.get('a_' + action) ?? ActionIndex.NULL;
            if (states[index]) {
                states[index].action = newAction;
            }

            [frame, index, action] = tokens();
        }

        // PD2 has a bunch of [CODEPTR] blocks but many are actually frame blocks
        function tokens(): [string, number, string] {
            let parts = lines[i + 1].split('=');
            let frameIndex = parseInt(parts[0].split(' ')[1]);
            return [parts[0].split(' ')[0].toLowerCase(), frameIndex, parts[1]?.trim().toLowerCase()];
        }
    }
}
