<script lang="ts">
    import { T, useTask, useThrelte } from "@threlte/core";
    import { useAppContext } from "../../DoomContext";
    import { HALF_PI } from "../../../doom";
    import { useDoomMap } from "../Context.svelte";
    import { PerspectiveCamera } from "three";

    interface Props {
        yScale: number;
        interpolate: boolean;
    }
    const { yScale, interpolate }: Props = $props();

    // TODO: most cameras (except ortho) only differ by how they set position and angle. We should consolidate
    const { fov, interpolateMovement } = useAppContext().settings;
    const { map, camera } = useDoomMap();
    const { viewHeight } = map.player;

    const { tick, tickN } = map.game.time;
    const { position, angle } = camera;
    position.update(p => p.copy(map.player.position));

    let lasttick = $tickN;

    let cam = $state<PerspectiveCamera>()
    let dp = { x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0 };
    useTask(() => {
        if (!interpolate) {
            dp.x = dp.y = dp.ax = dp.ay = dp.az = 0;
            dp.z = -map.player.deltaSectorZFloor;
        } else if (lasttick !== $tickN) {
            lasttick = $tickN;

            dp.ax = $angle.x - (map.player.pitch + HALF_PI);
            dp.az = $angle.z - (map.player.direction - HALF_PI)
            dp.x = $position.x - map.player.position.x;
            dp.y = $position.y - map.player.position.y;
            dp.z = $position.z - (map.player.position.z + $viewHeight);
        }

        $position.x = map.player.position.x;
        $position.y = map.player.position.y;
        $position.z = map.player.position.z + $viewHeight;
        $angle.x = map.player.pitch + HALF_PI;
        $angle.z = map.player.direction - HALF_PI;

        // NB: update camera here instead of using threlte properties because it is less janky
        const dt = map.player.teleported || !$interpolateMovement ? 0 : $tick - Math.trunc($tick) - 1;
        cam.rotation.x = $angle.x - dp.ax * dt;
        cam.rotation.y = $angle.y - dp.ay * dt;
        cam.rotation.z = $angle.z - dp.az * dt;
        cam.position.x = $position.x - dp.x * dt;
        cam.position.y = $position.y - dp.y * dt;
        cam.position.z = $position.z - dp.z * dt;
    }, { stage: useThrelte().renderStage, before: 'doom-render' });
</script>

<T.PerspectiveCamera bind:ref={cam}
    makeDefault
    rotation.order={$angle.order}
    far={100000}
    fov={$fov}
    scale.y={yScale}
/>
