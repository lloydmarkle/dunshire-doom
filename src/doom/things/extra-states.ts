import { ActionIndex, MapObjectIndex } from "../doom-things-info";
import type { MapObject } from "../map-object";
import { canMeleeAttack, faceTarget } from "./monsters";
import { radiusDamage } from "./obstacles";

// There is a somewhat common set of code pointers defined for source ports
// We've implemented some and may add to this list over time
// https://doomwiki.org/wiki/DeHackEd#Source_port_code_pointers
export const extraActions: { [key: number]: (mobj: MapObject) => void } = {
	[ActionIndex.A_Detonate]: mobj => radiusDamage(mobj.info.damage, mobj, mobj.chaseTarget),

	[ActionIndex.A_RandomJump]: mobj => {
        const state = mobj.states[mobj.stateIndex];
        const num = mobj.rng.int(0, 255);
        if (num < state.misc2) {
            mobj.setState(state.misc1);
        }
    },

	[ActionIndex.A_Scratch]: mobj => {
        if (!mobj.chaseTarget) {
            return;
        }
        const state = mobj.states[mobj.stateIndex];
        faceTarget(mobj, mobj.chaseTarget);
        if (state.misc1 > 0 && state.misc2 > 0 && canMeleeAttack(mobj, mobj.chaseTarget)) {
            mobj.chaseTarget.damage(state.misc1, mobj, mobj);
            mobj.map.game.playSound(state.misc2, mobj);
        }
    },
};