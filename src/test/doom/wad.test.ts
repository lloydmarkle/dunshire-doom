import * as fs from 'fs';
import * as path from 'path';
import { ActionIndex, DoomWad, MFFlags, WadFile, states as defaultStates } from "../../doom";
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
        let harmonyWad: DoomWad;
        let hacxWad: DoomWad;
        before(() => {
            pd2Wad = loadWad(['doom2', 'PD2']);
            harmonyWad = loadWad(['doom2', 'harmonyc']);
            hacxWad = loadWad(['doom2', 'hacx']);
        })

        it('defines a game with 968 states and 137 map objects', () => {
            const wad = loadWad(['doom']);
            expect(wad.gameDefinitions.states.length).to.equal(968)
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

        it('dehacked new frames fill in gaps', () => {
            expect(pd2Wad.gameDefinitions.states[967].spriteName).to.not.be.null
        });

        it('dehacked thing blocks customizes mobj info', () => {
            expect(pd2Wad.gameDefinitions.info[42].radius).to.eq(32);
            expect(pd2Wad.gameDefinitions.info[42].painsound).to.eq(92);
            expect(pd2Wad.gameDefinitions.info[42].deathsound).to.eq(92);
            expect(pd2Wad.gameDefinitions.info[42].mass).to.eq(1_000_000);
        });

        it('dehacked [strings] block replaces strings', () => {
            expect(pd2Wad.gameDefinitions.text.HUSTR_1).to.equal('MAP01: Drunken Sailerz Early in the Morning');
            expect(pd2Wad.gameDefinitions.text.C2TEXT).to.satisfy(e => typeof e === 'string' && e.startsWith('Blimey!\nIt seems'));
        })

        it('dehacked creates new things in mobj info', () => {
            expect(pd2Wad.gameDefinitions.info[139].radius).to.eq(20);
            expect(pd2Wad.gameDefinitions.info[139].height).to.eq(60);
            expect(pd2Wad.gameDefinitions.info[139].mass).to.eq(200);
        });

        it('dehacked thing sets flags', () => {
            expect(pd2Wad.gameDefinitions.info[123].flags).to.equal(MFFlags.MF_NOGRAVITY | MFFlags.MF_SPAWNCEILING);
        });

        it('dehacked pointer/codep assigns default state action', () => {
            expect(hacxWad.gameDefinitions.states[380].action).to.equal(defaultStates[648].action);
            expect(hacxWad.gameDefinitions.states[418].action).to.equal(defaultStates[380].action);
        });

        it('dehacked remaps music tracks', () => {
            expect(hacxWad.gameDefinitions.text.D2MUS_01).to.equal('hacx01');
            expect(hacxWad.gameDefinitions.text.D_DM2INT).to.equal('haxint');
        })

        it('dehacked weapons block changes weapon definitions', () => {
            const pistol = harmonyWad.gameDefinitions.weapons.find(e => e.name === 'pistol').fn();
            expect(pistol.attackState).to.equal(14);
            expect(pistol.flashState).to.equal(55);
        });

        it('dehacked ammo block configures ammo', () => {
            expect(harmonyWad.gameDefinitions.ammo['shells'].pickup).to.equal(2);
            expect(harmonyWad.gameDefinitions.ammo['shells'].max).to.equal(24);
        });

        it('dehacked text blocks replace text', () => {
            expect(hacxWad.gameDefinitions.text.GOTSHOTGUN).to.equal('You got a Tazer!!');
            expect(harmonyWad._T('HUSTR_24')).to.equal('map24: empty map')
            expect(harmonyWad._T('HUSTR_11')).to.equal('map11: echidna')
            expect(harmonyWad._T('HUSTR_10')).to.equal('map10: the radioactive zone')
            expect(harmonyWad._T('GOTCELL')).to.equal('Chaos bar')
            expect(harmonyWad._T('C1TEXT').split('\n')).to.deep.equal([
                "YOUR LEADER AND FRIEND AMIRA WAS ABDUCTED.",
                "THE MUTANTS OF THE PAX POX HAVE TAKEN HER",
                "BUT YOU DON'T KNOW WHERE TO.",
                "",
                "THIS WEAPONS FACTORY PRODUCED MANY OF THE",
                "WEAPONS THAT HELPED CREATE THE MUTANTS.",
                "IT MAKES SENSE YOU WILL BE ABLE TO FIND MORE",
                "INFORMATION HERE AND HOPEFULLY A WAY TO",
                "END THE PAX POX ONCE AND FOR ALL...",
                "",
                "HERE WE GO!",
            ])
        });
    });
});