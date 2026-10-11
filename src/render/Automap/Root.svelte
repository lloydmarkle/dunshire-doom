<script lang="ts" module>
    const overlayAlpha = [.3, .6, 1];
    // store in a module so it persists for the duration of the session.
    let overlayIndex = $state(1);
    export const cycleOverlay = () => {
        overlayIndex = (overlayIndex + 1) % overlayAlpha.length;
        console.log('overlay index?',overlayIndex)
    }

    // colour schemes (classic, crispy, boom, zdoom)
    const colourSchemes = {
        // map
        'background': [0, 0, 247, 139],
        'grid': [104, 104, 104, 70],
        'wall': [176, 180,  23, 239],
        'fdwall': [64, 70,  55, 135],
        'cdwall': [231, 163, 215, 76],
        'closed': [231, 209, 208, 0],
        'secret': [0, 251, 252, 251],
        'foundSecret': [0, 112, 112, 251],
        'flat': [96, 96, 88, 95],
        'unseen': [99, 99, 104, 100],
        // things
        'thing': [112, 112, 112, 4],
        'crosshair': [96, 96, 208, 97],
        'player': [209, 209, 208, 209],
        'friend': [252, 252, 252, 4],
        'enemy': [112, 176, 177, 4],
        'item': [112, 231, 231, 4],
    };
    export type AutomapColourScheme = { [key in keyof typeof colourSchemes]: Color };
</script>
<script lang="ts">
    import { Color, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, type Scene } from "three";
    import { HALF_PI, type MapRuntime, maxZ } from "../../doom";
    import { extend, T, useTask, useThrelte } from "@threlte/core";
    import { useFBO } from "@threlte/extras";
    import { LineSegments2, ShaderPass } from "three/examples/jsm/Addons";
    import { Pass } from "three/examples/jsm/postprocessing/Pass";
    import { expoIn } from "svelte/easing";
    import Things from "./Things.svelte";
    import MapMarkers from "./MapMarkers.svelte";
    import PlayerArrow from "./PlayerArrow.svelte";
    import WallGeometry, { buildWallClipper } from "./WallGeometry.svelte";
    import { useAppContext, useDoom, type KeyMap } from "../DoomContext";
    import BlockMap from "../Components/BlockMap.svelte";
    import { onMount } from "svelte";
    extend({ LineSegments2 });

    interface Props {
        map: MapRuntime;
        paused: boolean;
        pass: Pass;
    }
    let { map, paused, pass = $bindable() }: Props = $props();

    const { keymap, fov, automapColours, automapMode, automapGrid, automapFollow, automapRotate } = useAppContext().settings;
    const { showAutomap } = useDoom();
    const { renderer, renderStage } = useThrelte();
    const fbo = useFBO();

    let angle = $state(0);
    let { zoom, viewPosition, marks } = $state((() => map.automap)());
    let markIndex = marks.indexOf(null) === -1 ? 0 : marks.indexOf(null);
    $effect(() => {
        map.automap.zoom = zoom;
        map.automap.viewPosition = viewPosition;
        map.automap.marks = marks;
    });

    const palette = $derived(map.game.wad.palettes[0]);
    const colourSchemeIndex = $derived(['classic', 'crispy', 'boom', 'zdoom'].indexOf($automapColours));
    const colourScheme = $derived(
        Object.entries(colourSchemes).reduce((obj, [key, colour]) => {
            obj[key] = new Color(palette[colour[colourSchemeIndex]]).convertSRGBToLinear();
            return obj;
        }, {} as AutomapColourScheme));

    const automapPass = new ShaderPass({
        uniforms: {
            tDiffuse: { value: null },
            tBlend: { value: null },
            tLevel: { value: overlayAlpha[overlayIndex] },
        },
        vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tBlend;
        uniform float tLevel;
        varying vec2 vUv;
        void main() {
            gl_FragColor = mix(texture2D(tDiffuse, vUv), texture2D(tBlend, vUv), tLevel);
        }`,
    });
    const overlayColour = $derived(overlayAlpha[overlayIndex] === 1 ? colourScheme.background : new Color('black'));

    // reveal map as it becomes visible
    class ClipPerformanceMonitor {
        private clipTimeSpot = 0;
        private clipTiming = $state(new Array(8).fill(0));
        private clipTimeAvg = $derived(this.clipTiming.reduce((t, n) => t + n, 0) / this.clipTiming.length);
        clipDistance = $derived(
            this.clipTimeAvg < 1 ? 100_000 :
            this.clipTimeAvg < 2 ? 10_000 :
            this.clipTimeAvg < 4 ? 5_000 :
            this.clipTimeAvg < 6 ? 2_000 :
            500);
        clipFrequency = $derived(
            this.clipTimeAvg < 1 ? 2 :
            this.clipTimeAvg < 2 ? 4 :
            this.clipTimeAvg < 4 ? 8 :
            this.clipTimeAvg < 6 ? 16 :
            35); // once per second

        measure(t0: number) {
            this.clipTiming[this.clipTimeSpot++ % this.clipTiming.length] = performance.now() - t0;
        }
    }
    const perf = new ClipPerformanceMonitor();
    const tickN = $derived(map.game.time.tickN);
    const wallClipper = $derived(buildWallClipper(map.data, map.automap.lines));
    const clipCam = $derived.by(() => {
        const cam = new PerspectiveCamera($fov, 1, .01, perf.clipDistance);
        cam.rotation.x = HALF_PI;
        cam.rotation.order = 'ZXY';
        return cam;
    });
    $effect(() => {
        // only update the map periodically because (at least for me), it's kind of expensive on large maps
        if ($tickN % perf.clipFrequency === 0) {
            const t0 = performance.now();
            clipCam.position.set(map.player.position.x, map.player.position.y, 0);
            clipCam.rotation.z = map.player.direction - HALF_PI;
            clipCam.updateMatrixWorld();
            wallClipper(clipCam);
            perf.measure(t0);
        }
    });
    $effect(() => { automapPass.uniforms.tLevel.value = overlayAlpha[overlayIndex] });

    // only set hud message after onMount. Kind of a hack. Maybe these subscriptions should move somewhere else?
    let init = false;
    onMount(() => automapFollow.subscribe(follow => init &&
        map.player.hudMessage.set(follow
            ? map.game.wad.gameDefinitions.text.M_MAPFOLLOW_ON
            : map.game.wad.gameDefinitions.text.M_MAPFOLLOW_OFF)));
    onMount(() => automapRotate.subscribe(rotate => init &&
        map.player.hudMessage.set(rotate
            ? map.game.wad.gameDefinitions.text.M_MAPROTATE_ON
            : map.game.wad.gameDefinitions.text.M_MAPROTATE_OFF)));
    onMount(() => init = true);

    let automapOverride = {
        'seen': 0,
        'map-only': 2,
        'everything': 3,
    };
    let visibilityOverride = $state(0);
    let screenZoom = $derived(expoIn(zoom / 1000) * 10);
    let scene = $state<Scene>();
    let cam = $state<OrthographicCamera>();
    useTask(delta => {
        if (!$showAutomap) {
            pass = null;
            return;
        }
        pass = automapPass;
        processKeyboardInput();

        angle = map.automap.rotation + ($automapRotate ? map.player.direction - HALF_PI : 0);
        const move = 600 * (input.shift ? 5 : 1) * delta / screenZoom;
        if ($automapFollow) {
            viewPosition.x = map.player.position.x;
            viewPosition.y = map.player.position.y;
        } else {
            viewPosition.x += move * (Math.cos(angle) * input.x + Math.cos(angle - HALF_PI) * input.y);
            viewPosition.y += move * (Math.sin(angle) * input.x + Math.sin(angle - HALF_PI) * input.y);
        }
        zoom = Math.max(100, Math.min(1400, map.automap.zoom + map.game.input.aim.z + input.z * move * screenZoom));
        map.game.input.aim.setZ(0);

        visibilityOverride = automapOverride[$automapMode] || (map.player.inventory.val.items.computerMap ? 1 : 0);

        const lastRenderTarget = renderer.getRenderTarget();
        renderer.setRenderTarget(fbo);
        renderer.render(scene, cam);
        renderer.setRenderTarget(lastRenderTarget);

        automapPass.uniforms.tBlend.value = fbo.texture;
    }, { stage: renderStage, before: 'doom-render' });

    const buildKeyMap = (km: Partial<KeyMap>, keyFn: any) =>
        Object.entries(km).reduce((map, k) => {
            if (k[0] in keyFn) {
                k[1].forEach(key => map[key] = keyFn[k[0]]);
            }
            return map;
        }, {} as { [key: string]: () => void });

    const activeKeys = $derived(buildKeyMap($keymap, {
        'automap-marker': () => {
            map.player.hudMessage.set(map.game.wad.gameDefinitions.text.M_MAPMARK.replace('%d', (markIndex % 10).toString()));
            marks[markIndex++ % 10] = { x: viewPosition.x, y: viewPosition.y };
        },
        'automap-clear': () => {
            map.player.hudMessage.set(map.game.wad.gameDefinitions.text.M_MAPCLEAR);
            markIndex = 0;
            marks.fill(null);
        },
        'automap-grid': () => $automapGrid = !$automapGrid,
        'automap-toggle': () => $showAutomap = !$showAutomap,
        'automap-follow': () => $automapFollow = !$automapFollow,
        'automap-overlay': cycleOverlay,
        'automap-rotate': () => $automapRotate = !$automapRotate,
    }));
    const inactiveKeys = $derived(buildKeyMap($keymap, { 'automap-toggle': () => $showAutomap = !$showAutomap }));
    const keyMap = $derived(paused ? {} : $showAutomap ? activeKeys : inactiveKeys);

    const input = { x: 0, y: 0, z: 0, shift: false };
    const holdKeys = $derived(buildKeyMap($keymap, {
        'automap-up': () => input.y = -1,
        'automap-down': () => input.y = 1,
        'automap-left': () => input.x = -1,
        'automap-right': () => input.x = 1,
        'automap-zoom-in': () => input.z = 1,
        'automap-zoom-out': () => input.z = -1,
        'r': () => input.shift = true,
    }));

    const keyState: { [code: string]: boolean } = {};
    const processKeyboardInput = () => {
        input.x = input.y = input.z = 0;
        input.shift = false;
        Object.entries(keyState).forEach(([code, pressed]) => pressed && holdKeys[code]());
    }

    const preventDefault = (ev: KeyboardEvent) =>
        !ev.metaKey && !ev.ctrlKey && ev.preventDefault();
    const keydown = (ev: KeyboardEvent) => {
        if (ev.code in keyMap) {
            keyMap[ev.code]();
            preventDefault(ev);
        }
        if ($showAutomap && !paused && ev.code in holdKeys) {
            keyState[ev.code] = true;
            preventDefault(ev);
        }
    };
    const keyup = (ev: KeyboardEvent) => {
        if (ev.code in holdKeys) {
            keyState[ev.code] = false;
        }
    };
</script>

<svelte:window onkeydown={keydown} onkeyup={keyup} />

<T.Scene attach={false} bind:ref={scene} background={overlayColour}>
    <T.OrthographicCamera bind:ref={cam}
        rotation.x={0}
        rotation.y={0}
        rotation.z={angle}
        position.x={viewPosition.x}
        position.y={viewPosition.y}
        position.z={maxZ}
        far={2 * (maxZ + 1)}
        zoom={screenZoom}
    />

    <T.AmbientLight color={'white'} intensity={4} />

    {#if $showAutomap}
        <WallGeometry {map} {colourScheme} visLevel={visibilityOverride} />

        {#if visibilityOverride > 2}
            <Things {map} {colourScheme} />
        {/if}

        {#if $automapGrid}
            <BlockMap {map} colour={colourScheme.grid} />
        {/if}

        <MapMarkers {marks} {angle} />

        {#if !$automapFollow}
            <T.Mesh
                geometry={new PlaneGeometry(4, 4)}
                material={new MeshBasicMaterial({ color: colourScheme.crosshair })}
                position.x={viewPosition.x}
                position.y={viewPosition.y}
            />
        {/if}

        <PlayerArrow player={map.player} color={colourScheme.player} style={visibilityOverride} />
    {/if}
</T.Scene>
