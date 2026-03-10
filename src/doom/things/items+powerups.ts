import { type ThingType } from '.';
import { SoundIndex } from '../doom-things-info';
import { ticksPerSecond } from '../math';
import type { AmmoType, PlayerInventory, PlayerMapObject } from "../map-object";
import { giveAmmo } from './ammunitions';
import { itemPickedUp, noPickUp } from './pickup';
import type { GameDefinition, MessageId } from '../wad/game-definitions';


const giveArmor =
    (type: 1 | 2) =>
    (player: PlayerMapObject) => {
        // is this right? it would be good to find a mod that plays with maxArmor and green/blue armor class
        const amount = type === 2
            ? player.map.game.wad.gameDefinitions.misc.maxArmor
            : player.map.game.wad.gameDefinitions.misc.maxArmor * .5;
        const armorClass = type === 2
            ? player.map.game.wad.gameDefinitions.misc.blueArmorClass
            : player.map.game.wad.gameDefinitions.misc.greenArmorClass;
        let pickedUp = false;
        player.inventory.update(inv => {
            let units = amount * armorClass;
            if (inv.armor < units) {
                pickedUp = true;
                inv.armorType = armorClass;
                inv.armor = amount;
            }
            return inv;
        });
        return pickedUp
            ? itemPickedUp(SoundIndex.sfx_itemup, type === 2 ? 'GOTMEGA' : 'GOTARMOR')
            : noPickUp();
    };

const healthPack =
    (amount: number, message: MessageId, lowHealthMessage?: MessageId) =>
    (player: PlayerMapObject) => {
        let pickedUp = false;
        const defaultHealth = player.map.game.wad.gameDefinitions.misc.initialHealth
        const msg = player.health < (defaultHealth * .25) ? (lowHealthMessage ?? message) : message;
        if (player.health < defaultHealth) {
            player.health = Math.min(defaultHealth, player.health + amount);
            pickedUp = true;
        }
        return pickedUp
            ? itemPickedUp(SoundIndex.sfx_itemup, msg)
            : noPickUp();
    };

const healthBonus =
    (amount: number, sound: SoundIndex, message: MessageId) =>
    (player: PlayerMapObject) => {
        let change = amount === 100 ? player.map.game.wad.gameDefinitions.misc.soulsphereHealth : amount;
        // is this right? I'm not sure
        let maxHealth = amount === 100 ? player.map.game.wad.gameDefinitions.misc.maxSoulsphere : player.map.game.wad.gameDefinitions.misc.maxHealth;
        player.health = Math.min(maxHealth, player.health + change);
        return itemPickedUp(sound, message);
    };

const updateInventory =
    (message: MessageId, fn: (inv: PlayerInventory, defs: GameDefinition) => void, sound = SoundIndex.sfx_getpow) =>
    (player: PlayerMapObject) => {
        player.inventory.update(inv => {
            fn(inv, player.map.game.wad.gameDefinitions);
            return inv;
        });
        return itemPickedUp(sound, message);
    };

const giveRadSuit = updateInventory('GOTSUIT', inv => inv.items.radiationSuitTicks = 60 * ticksPerSecond);
const giveInvlun = updateInventory('GOTINVUL', inv => inv.items.invincibilityTicks = 30 * ticksPerSecond);
const giveInvis = updateInventory('GOTINVIS', inv => inv.items.invisibilityTicks = 120 * ticksPerSecond);
const giveLightGoggles = updateInventory('GOTVISOR', inv => inv.items.nightVisionTicks = 60 * ticksPerSecond);
const giveBerserk = (player: PlayerMapObject) => {
    player.health = Math.max(player.health, player.map.game.wad.gameDefinitions.misc.initialHealth);
    player.inventory.update(inv => {
        inv.items.berserkTicks = 20 * ticksPerSecond;
        inv.items.berserk = true;
        return inv;
    });
    // switch to fists
    player.nextWeapon = player.inventory.val.weapons[0];
    return itemPickedUp(SoundIndex.sfx_getpow, 'GOTBERSERK');
};

const giveMap = updateInventory('GOTMAP', inv => inv.items.computerMap = true);
const armorBonus = updateInventory('GOTARMBONUS', (inv, def) => inv.armor = Math.min(def.misc.maxArmor, inv.armor + 1), SoundIndex.sfx_itemup);
const giveMega = (player: PlayerMapObject) => {
    const defs = player.map.game.wad.gameDefinitions;
    player.health = defs.misc.megasphereHealth;
    giveArmor(2)(player);
    return itemPickedUp(SoundIndex.sfx_getpow, 'GOTMSPHERE');
};
const giveBackpack = (player: PlayerMapObject) => {
    player.inventory.update(inv => {
        Object.keys(player.map.game.wad.gameDefinitions.ammo).forEach((type: AmmoType) => {
            inv.ammo[type].max = player.map.game.wad.gameDefinitions.ammo[type].max * 2;
            giveAmmo(player, inv, type, 1)
        });
        return inv;
    });
    return itemPickedUp(SoundIndex.sfx_itemup, 'GOTBACKPACK');
};

// kind of a stray observation but the names "items" and "powerups" feel reversed to me. I'm taking them from
// https://doomwiki.org/wiki/Thing_types but these items all use the sfx_getpow sound while most powerulps use
// the sfx_itemup sound. Not important but I'm always a little confused
export const items: ThingType[] = [
    { type: 83, class: 'I', description: 'Megasphere', onPickup: giveMega },
    { type: 2013, class: 'I', description: 'Supercharge', onPickup: healthBonus(100, SoundIndex.sfx_getpow, 'GOTSUPER') },
    { type: 2014, class: 'I', description: 'Health bonus', onPickup: healthBonus(1, SoundIndex.sfx_itemup, 'GOTHTHBONUS') },
    { type: 2015, class: 'I', description: 'Armor bonus', onPickup: armorBonus },
    { type: 2022, class: 'I', description: 'Invulnerability', onPickup: giveInvlun },
    { type: 2023, class: 'I', description: 'Berserk', onPickup: giveBerserk },
    { type: 2024, class: 'I', description: 'Partial invisibility', onPickup: giveInvis },
    { type: 2026, class: 'I', description: 'Computer area map', onPickup: giveMap },
    { type: 2045, class: 'I', description: 'Light amplification visor', onPickup: giveLightGoggles },
];

export const powerups: ThingType[] = [
    { type: 8, class: 'P', description: 'Backpack', onPickup: giveBackpack },
    { type: 2011, class: 'P', description: 'Stimpack', onPickup: healthPack(10, 'GOTSTIM') },
    { type: 2012, class: 'P', description: 'Medikit', onPickup: healthPack(25, 'GOTMEDIKIT', 'GOTMEDINEED') },
    { type: 2018, class: 'P', description: 'Armor', onPickup: giveArmor(1) },
    { type: 2019, class: 'P', description: 'Megaarmor', onPickup: giveArmor(2) },
    { type: 2025, class: 'P', description: 'Radiation shielding suit', onPickup: giveRadSuit },
];
