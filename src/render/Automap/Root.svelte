<script lang="ts">
    import { OrthographicCamera, ShaderMaterial, type Scene } from "three";
    import { HALF_PI, type MapRuntime, maxZ } from "../../doom";
    import { buildLightMap } from "../R2/MapLighting";
    import { onDestroy } from "svelte";
    import { T, useTask, useThrelte } from "@threlte/core";
    import MapGeometry from "../R2/MapGeometry.svelte";
    import { useFBO } from "@threlte/extras";
    import { ShaderPass } from "three/examples/jsm/Addons";
    import { Pass } from "three/examples/jsm/postprocessing/Pass";
    import { expoIn } from "svelte/easing";

    interface Props {
        map: MapRuntime;
        pass: Pass;
    }
    let { map, pass = $bindable() }: Props = $props();

    const { renderer, renderStage } = useThrelte();
    const fbo = useFBO();

    const lighting = buildLightMap(map);
    onDestroy(lighting.dispose);

    const automapPass = new ShaderPass({
        uniforms: {
            tDiffuse: { value: null },
            tScene: { value: null },
        },
        vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tScene;
        varying vec2 vUv;
        void main() {
            gl_FragColor = mix(texture2D(tDiffuse, vUv), texture2D(tScene, vUv), .7);
        }`,
    });
    pass = automapPass;

    const mat = new ShaderMaterial({
        uniforms: {
            'map': { value: null },
            'time': { value: 1.0 },
        },
        vertexShader: `
        #include <common>
        varying vec3 vNormal;
        varying vec2 vUv;
        void main() {
            vUv = uv;
            vNormal = normal;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: `
        #include <common>
        varying vec3 vNormal;
        varying vec2 vUv;
        void main() {
            // float n = dot(vNormal, vec3(0.0, 0.0, 1.0));
            // if (n < 0.0) {
            //     discard;
            // }
            gl_FragColor = vec4(vNormal * .5 + .5, 1.0);
        }`,
    });

    let zoom = $state(500);
    let scene = $state<Scene>();
    let cam = $state<OrthographicCamera>();
    useTask(() => {
        cam.rotation.z = map.player.direction - HALF_PI;
        cam.position.x = map.player.position.x;
        cam.position.y = map.player.position.y;

        const lastRenderTarget = renderer.getRenderTarget();
        renderer.setRenderTarget(fbo);
        renderer.render(scene, cam);
        renderer.setRenderTarget(lastRenderTarget);

        automapPass.uniforms.tScene.value = fbo.texture;

        zoom = Math.max(200, Math.min(1000, zoom + map.game.input.aim.z));
        map.game.input.aim.setZ(0);
    }, { stage: renderStage, before: 'doom-render' });
</script>

<T.Scene attach={() => {}} bind:ref={scene}>
    <T.OrthographicCamera bind:ref={cam}
        rotation.x={0}
        rotation.y={0}
        position.z={maxZ}
        far={2 * (maxZ + 1)}
        zoom={expoIn(zoom / 1000) * 10}
    />
    <T.AmbientLight color={'white'} intensity={4} />
    <MapGeometry {map} {lighting}>
        <T is={mat} attach="material" slot="material" />
        <T is={mat} attach="material" slot="tmaterial" />
    </MapGeometry>
</T.Scene>
