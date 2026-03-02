<script lang="ts">
    import { T } from "@threlte/core";
    import { TextureAtlas } from "../R2/TextureAtlas";
    import { type Vertex } from "../../doom";
    import { useDoom } from "../DoomContext";
    import { MeshBasicMaterial, PlaneGeometry, Texture } from "three";

    interface Props {
        marks: Vertex[];
        angle: number;
    }
    const { marks, angle }: Props = $props();
    const { wad } = useDoom();

    // texture resources are attached to the component tree (below) so they are automatically disposed
    const geometry = new PlaneGeometry(30, 60);
    const atlas = $derived.by(() => {
        // building an atlas is more efficient than having many textures, right?
        const atlas = new TextureAtlas(256);
        for (let i = 0; i < 10; i++) {
            atlas.insertTexture(wad.graphic('STGNUM' + i))
        }
        atlas.commit();
        return atlas;
    });
    const numberTextures = $derived.by(() => {
        const sprites: Texture[] = [];
        for (let i = 0; i < 10; i++) {
            const tx = atlas.texture.clone();
            // NB: flipY for individual images (not the sprite as a whole)
            tx.offset.x = atlas.index.image.data[0 + i * 4];
            tx.offset.y = atlas.index.image.data[1 + i * 4] + atlas.index.image.data[3];
            tx.repeat.x = atlas.index.image.data[2];
            tx.repeat.y = -atlas.index.image.data[3];
            sprites.push(tx);
        }
        return sprites;
    });
</script>

<T is={atlas} />
{#each numberTextures as tx}
    <T is={tx} />
{/each}

{#each marks.filter(m => m) as mark, i}
    <T.Mesh {geometry}
        material={new MeshBasicMaterial({ map: numberTextures[i] })}
        position.x={mark.x}
        position.y={mark.y}
        rotation.z={angle}
    />
{/each}