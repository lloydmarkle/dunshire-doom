<script lang="ts">
    import { OrthographicCamera, ShaderMaterial, type Scene } from "three";
    import { HALF_PI, type MapRuntime, maxZ } from "../../doom";
    import { T, useTask, useThrelte } from "@threlte/core";
    import { useFBO } from "@threlte/extras";
    import { ShaderPass } from "three/examples/jsm/Addons";
    import { Pass } from "three/examples/jsm/postprocessing/Pass";
    import { expoIn } from "svelte/easing";
    import { useDoomMap } from "../Map/Context.svelte";
    import { buildMapGeometry } from "./GeometryBuilder";

    interface Props {
        map: MapRuntime;
        pass: Pass;
    }
    let { map, pass = $bindable() }: Props = $props();

    const { dataCache } = useDoomMap();
    const { renderer, renderStage } = useThrelte();
    const fbo = useFBO();

    console.time('am-geo')
    if (import.meta.hot) {
        import.meta.hot.acceptExports('GeometryBuilder', m => {
            dataCache.remove('automap');
        });
    }
    const { geometry } = dataCache.fetch('automap',
        () => buildMapGeometry(map),
        geom => geom.dispose());
    console.timeEnd('am-geo')

    // probably need to have some anti-aliasing when zoomed way out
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
        uniforms: {},
        vertexShader: `
        #include <common>
        attribute ivec2 doomMap;
        varying vec3 vColor;
        void main() {
            int c = doomMap.y;
            vColor = vec3(
                float((c >> 16) & 0xff),
                float((c >> 8) & 0xff),
                float((c >> 0) & 0xff)) / 255.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: `
        #include <common>
        varying vec3 vColor;
        void main() {
            gl_FragColor = vec4(vColor, 1.0);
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

    <T.Mesh {geometry}>
        <T is={mat} attach="material" />
    </T.Mesh>
</T.Scene>
