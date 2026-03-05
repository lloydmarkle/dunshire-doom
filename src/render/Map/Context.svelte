<script lang="ts" module>
    export class MapDataCache {
        private cache = new Map<string, any>();

        constructor(other?: MapDataCache) {
            if (other) {
                this.cache = other.cache;
                other.cache = new Map();
            }
        }

        dispose() {
            this.cache.values().forEach(v => v?.dispose?.());
            this.cache.clear();
        }

        fetch<T>(key: string, create: () => T): T {
            let item = this.cache.get(key);
            if (!item) {
                item = create();
                this.cache.set(key, item);
            }
            return item;
        }

        remove(key: string) {
            this.cache.get(key)?.dispose?.();
            this.cache.delete(key);
        }
    }

    const mapDataCache = (() => {
        let lastCacheKey = '';
        let lastCache = new MapDataCache();
        return (map: MapRuntime) => {
            const key = map ? map.name + ':' + map.game.wad.name : null;
            lastCache = new MapDataCache(lastCacheKey === key ? lastCache : null);
            lastCacheKey = key;
            return lastCache;
        };
    })();

    export const useDoomMap = (): {
        map: MapRuntime,
        dataCache: MapDataCache,
        renderSectors: RenderSector[],
        skyColor: Color,
        camera: { position: Store<Vector3>, angle: Store<Euler> },
    } => getContext('doom-map');
</script>
<script lang="ts">
    import { getContext, onDestroy, setContext } from "svelte";
    import { store, type MapRuntime, type Store } from "../../doom";
    import { buildRenderSectors, type RenderSector } from "../RenderData";
    import { Color, Euler, Vector3 } from "three";

    export let map: MapRuntime;

    const dataCache = mapDataCache(map);
    onDestroy(() => dataCache.dispose());

    const renderSectors = map ? dataCache.fetch('renderSectors', () => buildRenderSectors(map.game.wad, map)) : [];

    const camera = {
        position: store(new Vector3()),
        angle: store(new Euler(0, 0, 0, 'ZXY')),
    };
    const skyColor = new Color('grey');
    setContext<ReturnType<typeof useDoomMap>>('doom-map', { dataCache, skyColor, map, renderSectors, camera });

    // NB: we don't use a reactive statement here because we're doing #if/#key below and we don't want to
    // pass a null map to <slot />
    const capturedMap = map;
</script>

{#if map}
    {#key map}
        <slot map={capturedMap} />
    {/key}
{/if}