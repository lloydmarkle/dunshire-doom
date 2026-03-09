// kind of internal game strings but they can be remapped via DEHACKED
// HACX apparently remaps a lot of these
const mapMusic = {
    // General music tracks
    D_INTRO: 'INTRO',
    D_INTER: 'INTER',
    D_DM2INT: 'DM2INT',
    D_DM2TTL: 'DM2TTL',
    D_VICTOR: 'VICTOR',
    D_BUNNY: 'BUNNY',
    D_READ_M: 'READ_M',

    // Music tracks (Doom II)
    D2MUS_01: "RUNNIN",
    D2MUS_02: "STALKS",
    D2MUS_03: "COUNTD",
    D2MUS_04: "BETWEE",
    D2MUS_05: "DOOM",
    D2MUS_06: "THE_DA",
    D2MUS_07: "SHAWN",
    D2MUS_08: "DDTBLU",
    D2MUS_09: "IN_CIT",
    D2MUS_10: "DEAD",
    D2MUS_11: "STLKS2",
    D2MUS_12: "THEDA2",
    D2MUS_13: "DOOM2",
    D2MUS_14: "DDTBL2",
    D2MUS_15: "RUNNI2",
    D2MUS_16: "DEAD2",
    D2MUS_17: "STLKS3",
    D2MUS_18: "ROMERO",
    D2MUS_19: "SHAWN2",
    D2MUS_20: "MESSAG",
    D2MUS_21: "COUNT2",
    D2MUS_22: "DDTBL3",
    D2MUS_23: "AMPIE",
    D2MUS_24: "THEDA3",
    D2MUS_25: "ADRIAN",
    D2MUS_26: "MESSG2",
    D2MUS_27: "ROMER2",
    D2MUS_28: "TENSE",
    D2MUS_29: "SHAWN3",
    D2MUS_30: "OPENIN",
    D2MUS_31: "EVIL",
    D2MUS_32: "ULTIMA",
}

const backgroundImages = {
    // VictoryText flats
    VICTORY_E1M8: 'FLOOR4_8',
    VICTORY_E2M8: 'SFLR6_1',
    VICTORY_E3M8: 'MFLR8_4',
    VICTORY_E4M8: 'MFLR8_3',
    VICTORY_MAP06: 'SLIME16',
    VICTORY_MAP11: 'RROCK14',
    VICTORY_MAP20: 'RROCK07',
    VICTORY_MAP30: 'RROCK17',
    VICTORY_MAP15: 'RROCK13',
    VICTORY_MAP31: 'RROCK19',
}

export const strings = { ...mapMusic, ...backgroundImages };