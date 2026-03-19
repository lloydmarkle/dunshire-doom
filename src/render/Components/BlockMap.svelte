<script lang="ts">
    import type { Color } from "three";
    import { HALF_PI, type MapRuntime } from "../../doom";
    import { T } from "@threlte/core";

    interface Props {
        map: MapRuntime;
        colour: Color;
        playerZ?: number;
    }
    let { map, colour, playerZ = 0 }: Props = $props();

    const bbox = $derived(map.data.blockMapBounds);
    const size = $derived(Math.max(bbox.right - bbox.left, bbox.top - bbox.bottom));
</script>

<T.GridHelper
    args={[size, Math.ceil(size / 128), colour, colour]}
    rotation.x={HALF_PI}
    position.x={bbox.left + size * .5}
    position.y={bbox.bottom + size * .5}
    position.z={playerZ}
/>
