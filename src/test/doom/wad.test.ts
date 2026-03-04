import * as fs from 'fs';
import * as path from 'path';
import { DoomWad, WadFile } from "../../doom";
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
    });
});