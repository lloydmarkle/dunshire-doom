import { mapObjectInfo, states } from "../doom-things-info";
import type { DoomWad } from "./doomwad";

export function loadGameDefinitions(wad: DoomWad) {
    return { states, info: mapObjectInfo };
}