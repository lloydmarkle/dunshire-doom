import { ActionIndex, mapObjectInfo as defaultMapObjectInfo, states as defaultStates, type MapObjectInfo, type State } from "../doom-things-info";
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
        i += 1;
        if (lines[i] === '[CODEPTR]') {
            applyCodePtr();
        }
    }

    function applyCodePtr() {
        function splitCodePtrLine(): [string, number, string] {
            let parts = lines[i + 1].split('=');
            let frameIndex = parseInt(parts[0].split(' ')[1]);
            return [parts[0].split(' ')[0].toLowerCase(), frameIndex, parts[1]?.trim().toLowerCase()];
        }

        // PD2 has a bunch of [CODEPTR] blocks but many are actually frame blocks
        let [text, index, action] = splitCodePtrLine()
        while (text === 'frame' && !isNaN(index) && action?.length) {
            const newAction = lcActions.get('a_' + action) ?? ActionIndex.NULL;
            if (states[index]) {
            states[index].action = newAction;
            console.log('change','a_' + action,index, ActionIndex[newAction])
            }

            i += 1;
            [text, index, action] = splitCodePtrLine();
        }
    }
}
