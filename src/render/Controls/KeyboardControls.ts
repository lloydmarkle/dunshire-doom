import type { Action, ActionReturn } from 'svelte/action';
import type { ControllerInput } from '../../doom';
import type { KeyMap } from '../DoomContext';

interface Params {
    input: ControllerInput;
    keymap: KeyMap;
    showAutomap: boolean;
}

export const keyboardControls: Action<HTMLElement, Params> =
(node, params): ActionReturn => {
    const doc = node.ownerDocument;
    let { input } = params;

    const propFromFn = {
        'mf': 'forward',
        'mb': 'backward',
        'ml': 'left',
        'mr': 'right',
        'mu': 'up',
        'md': 'down',
        'u': 'use',
        'a': 'attack',
        'r': 'run',
        's': 'slow',
    }
    type KeyFunctions = keyof KeyMap;
    const buildKeyMap = (params: Params) => {
        // if automap is showing then ignore any keypresses that should go to the automap
        // there is probably a much better way to do this...
        const automapKeys = !params.showAutomap ? []
            : Object.entries(params.keymap).filter(e => e[0].startsWith('automap')).map(e => e[1]).flat();
        return Object.entries(params.keymap).reduce((map, k) => {
            if (k[0].startsWith('automap')) {
                // automap keys are handled elsewhere
                return map;
            }
            k[1].filter(e => !automapKeys.includes(e)).forEach(key => map[key] = k[0] as KeyFunctions);
            return map;
        }, {} as { [key: string]: KeyFunctions });
    };
    let keyMapping = buildKeyMap(params);

    const moveKeys = {
        left: 0,
        right: 0,
        up: 0,
        down: 0,
        forward: 0,
        backward: 0,
    }
    function updateMovement() {
        input.move.set(
            moveKeys.right - moveKeys.left,
            moveKeys.forward - moveKeys.backward,
            moveKeys.up - moveKeys.down
        );
    }

    clearInputState();
    doc.addEventListener('keydown', keydown);
    doc.addEventListener('keyup', keyup);
    const update = (params: Params) => {
        input = params.input;
        keyMapping = buildKeyMap(params);
    };
    const destroy = () => {
        doc.removeEventListener('keydown', keydown);
        doc.removeEventListener('keyup', keyup);
    }
    return { update, destroy };

    function keydown(ev: KeyboardEvent) {
        const fn = keyMapping[ev.code];
        if (ev.code === 'Slash') {
            // on firefox, slash opens up a quick find and we don't want that during gameplay
            ev.preventDefault();
        }

        if (!fn) {
            return;
        } else if (fn[0] === 'm') {
            moveKeys[propFromFn[fn]] = 1;
            updateMovement();
        } else if (fn[0] === 'w') {
            input.weaponKeyNum = fn.charCodeAt(1) - 48;
        } else {
            input[propFromFn[fn]] = true;
        }
    }

    function keyup(ev: KeyboardEvent) {
        const fn = keyMapping[ev.code];
        if (!fn) {
            return;
        } else if (fn[0] === 'm') {
            moveKeys[propFromFn[fn]] = 0;
            updateMovement();
        } else if (fn[0] === 'w') {
            // ignore because we switch weapons on key down
        } else {
            input[propFromFn[fn]] = false;
        }
    }

    function clearInputState() {
        input.move.set(0, 0, 0);
        Object.keys(propFromFn).filter(fn => fn[0] !== 'm')
            .forEach(fn => input[propFromFn[fn]] = false);
    }
};
