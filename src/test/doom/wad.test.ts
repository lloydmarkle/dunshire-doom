import * as fs from 'fs';
import * as path from 'path';
import { ActionIndex, DoomWad, WadFile } from "../../doom";
import { expect } from 'chai';

const loadWad = (wadNames: string[]) => {
    const wads = wadNames.map(wad => {
        const buff = fs.readFileSync(path.join(process.env.WADROOT, wad + '.wad'))
        return new WadFile(wad, buff.buffer);
    })
    return new DoomWad(wadNames.join('+'), wads);
}

describe('wad', () => {
    describe('game-def', () => {
        let pd2Wad: DoomWad;
        before(() => {
            pd2Wad = loadWad(['doom2', 'PD2']);;
        })

        it('defines a game with 967 states and 137 map objects', () => {
            const wad = loadWad(['doom']);
            expect(wad.gameDefinitions.states.length).to.equal(967)
            expect(wad.gameDefinitions.info.length).to.equal(137)
        });

        it('dehacked [CODEPTR] changes state code pointers', () => {
            expect(pd2Wad.gameDefinitions.states[6].action).to.equal(ActionIndex.A_Saw);
            expect(pd2Wad.gameDefinitions.states[93].action).to.equal(ActionIndex.A_Scream);
        });

        it('dehacked frame blocks updates state timing', () => {
            expect(pd2Wad.gameDefinitions.states[963].frame).to.equal(0);
            expect(pd2Wad.gameDefinitions.states[963].tics).to.equal(100);

            expect(pd2Wad.gameDefinitions.states[686].tics).to.equal(0);
            expect(pd2Wad.gameDefinitions.states[686].misc1).to.equal(684);
            expect(pd2Wad.gameDefinitions.states[686].misc2).to.equal(140);
            expect(pd2Wad.gameDefinitions.states[686].nextState).to.equal(676);
        });

        it('dehacked creates new frame blocks', () => {
            expect(pd2Wad.gameDefinitions.states[1044].spriteName).to.equal('GOR5');
            expect(pd2Wad.gameDefinitions.states[1044].frame).to.equal(1);
            expect(pd2Wad.gameDefinitions.states[1044].tics).to.equal(-1);
            expect(pd2Wad.gameDefinitions.states[1044].misc1).to.equal(1045);
            expect(pd2Wad.gameDefinitions.states[1044].misc2).to.equal(200);
            expect(pd2Wad.gameDefinitions.states[1044].action).to.equal(ActionIndex.A_RandomJump);
        });
    });
});