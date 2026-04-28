<script lang="ts">
    import { type MapRuntime } from "../../doom";
    import { useAppContext } from "../DoomContext";
    import SkyBox from "../Map/SkyBox.svelte";
    import Player from "../Map/Player.svelte";
    import MapGeometry from "./MapGeometry.svelte";
    import { interactivity } from "@threlte/extras";
    import EditorTagLink from "../Editor/EditorTagLink.svelte";
    import Sprites from './Sprite/Sprites.svelte';
    import type { SpriteSheet } from "./Sprite/SpriteAtlas";
    import { onDestroy } from "svelte";
    import { buildLightMap } from "./MapLighting";

    export let map: MapRuntime;
    export let spriteSheet: SpriteSheet;

    const lighting = buildLightMap(map);
    onDestroy(lighting.dispose);

    const { editor } = useAppContext();
    const interact = interactivity({ enabled: $editor.active });
    $: interact.enabled.set($editor.active);

    // NB: render player before MapGeometry/Sprites because it includes the camera and we want to update
    // camera first and then let sprites/map geometry pick up the correct camera position/angle
</script>

<SkyBox />

<Player />

<MapGeometry {map} {lighting} />

<Sprites {map} {spriteSheet} {lighting} />

<EditorTagLink {map} />
