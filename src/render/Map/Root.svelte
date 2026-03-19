<script lang="ts">
    import { type MapRuntime, type Store } from "../../doom";
    import { useAppContext } from "../DoomContext";
    import BlockMap from "../Components/BlockMap.svelte";
    import EditorTagLink from "../Editor/EditorTagLink.svelte";
    import Player from "./Player.svelte";
    import SkyBox from "./SkyBox.svelte";
    import Sector from "./Sector.svelte";
    import { interactivity } from "@threlte/extras";
    import ShotTrace from "./ShotTrace.svelte";
    import { onDestroy } from "svelte";
    import { bridgeEventsToReadables } from "./SvelteBridge";
    import { useDoomMap } from "./Context.svelte";
    import type { Vector3 } from "three";
    import type { settings } from "node:cluster";

    export let map: MapRuntime;
    const { renderSectors } = useDoomMap();
    const trev = map.trev;
    let tracers: typeof map.tracers;
    $: if ($trev) {
        tracers = map.tracers;
    }

    const automapGrid = useAppContext().settings.automapGrid;
    const { editor } = useAppContext();
    const interact = interactivity({ enabled: $editor.active });
    $: interact.enabled.set($editor.active);

    const bridge = bridgeEventsToReadables(map, renderSectors);
    onDestroy(bridge.dispose);
    const playerPos = map.player.renderData['position'] as Store<Vector3>;

    // Another similar hack
    $: map.synchronizeSpecials('r1');
    onDestroy(() => map.synchronizeSpecials());

    // TODO: to actually improve performance here, I think we'll have to implement some kind of PVS
    // based on the bsp tree https://cs.gmu.edu/~jchen/cs662/lecture5-2007.pdf
</script>

<SkyBox />

{#if $automapGrid}
    <BlockMap {map} playerZ={$playerPos.z + 1}/>
{/if}

{#each renderSectors as renderSector}
    <Sector {renderSector} />
{/each}

{#each tracers as trace (trace.id)}
    <ShotTrace {trace} />
{/each}

<Player /> <!-- and camera... -->

<EditorTagLink {map} />
