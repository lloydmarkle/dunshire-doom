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
        it('defines a game with 967 states and 137 map objects', () => {
            const wad = loadWad(['doom']);
            expect(wad.gameDefinitions.states.length).to.equal(967)
            expect(wad.gameDefinitions.info.length).to.equal(137)
        });

        it('dehacked [CODEPTR] changes code pointers', () => {
            const wad = loadWad(['doom2', 'PD2']);
            expect(wad.gameDefinitions.states[6].action).to.equal(ActionIndex.A_Saw);
            expect(wad.gameDefinitions.states[93].action).to.equal(ActionIndex.A_Scream);
        });
    });
});