<script lang="ts">
    import { T, extend } from "@threlte/core";
    import { BufferGeometry, LineSegments, Vector3 } from "three";
    import { LineMaterial, LineSegments2, LineSegmentsGeometry } from "three/examples/jsm/Addons";
    import type { MapObject } from "../../doom";
    import { monitorMapObject } from "../Map/SvelteBridge";
    extend({ LineSegments2 });

    interface Props {
        player: MapObject;
        style: number;
    }
    let { player, style }: Props = $props();

    const position = $state({ x: 0, y: 0, angle: 0 });
    $effect(() => monitorMapObject(player.map, player, mo => {
        position.x = mo.position.x;
        position.y = mo.position.y;
        position.angle = mo.direction;
    }));

    // preserved from am_map.c. I kind of love the way those vector graphic commands are written
    const R = $derived(8 / 7 * player.info.radius);
    const points = $derived((
        style === 0 ? [ // regular player arrow
            [[-R+R/8, 0], [R, 0]], // -----
            [[R, 0], [R-R/2, R/4]],  // ----->
            [[R, 0], [R-R/2, -R/4]],
            [[-R+R/8, 0], [-R-R/8, R/4]], // >---->
            [[-R+R/8, 0], [-R-R/8, -R/4]],
            [[-R+3*R/8, 0], [-R+R/8, R/4]], // >>--->
            [[-R+3*R/8, 0], [-R+R/8, -R/4]],
        ] : [ // cheats arrow
            [[-R+R/8, 0], [R, 0]], // -----
            [[R, 0], [R-R/2, R/6]],  // ----->
            [[R, 0], [R-R/2, -R/6]],
            [[-R+R/8, 0], [-R-R/8, R/6]], // >----->
            [[-R+R/8, 0], [-R-R/8, -R/6]],
            [[-R+3*R/8, 0], [-R+R/8, R/6]], // >>----->
            [[-R+3*R/8, 0], [-R+R/8, -R/6]],
            [[-R/2, 0], [-R/2, -R/6]], // >>-d--->
            [[-R/2, -R/6], [-R/2+R/6, -R/6]],
            [[-R/2+R/6, -R/6], [-R/2+R/6, R/4]],
            [[-R/6, 0], [-R/6, -R/6]], // >>-dd-->
            [[-R/6, -R/6], [0, -R/6]],
            [[0, -R/6], [0, R/4]],
            [[R/6, R/4], [R/6, -R/7]], // >>-ddt->
            [[R/6, -R/7], [R/6+R/32, -R/7-R/32]],
            [[R/6+R/32, -R/7-R/32], [R/6+R/10, -R/7]],
        ]).map(([[x1, y1], [x2, y2]]) => [new Vector3(x1, y1, 0), new Vector3(x2, y2, 0)]).flat()
    );
    const geometry = $derived(new LineSegmentsGeometry().fromLineSegments(new LineSegments(new BufferGeometry().setFromPoints(points))));
    const material = new LineMaterial({ color: 'white' });
</script>

<T.LineSegments2 {geometry} {material}
    rotation.z={position.angle}
    position.x={position.x}
    position.y={position.y}
/>