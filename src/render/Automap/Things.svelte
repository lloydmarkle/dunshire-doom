<script lang="ts">
    import { T } from "@threlte/core";
    import { onDestroy, onMount } from "svelte";
    import { MapObjectIndex, MapRuntime, MFFlags, type MapObject } from "../../doom";
    import { InstancedMesh, LineBasicMaterial, Material, Matrix4, Object3D, Path, Quaternion, Shape, ShapeGeometry, Vector3 } from "three";
    import type { AutomapColourScheme } from "./Root.svelte";

    interface Props {
        map: MapRuntime;
        colourScheme: AutomapColourScheme;
    }
    let { map, colourScheme }: Props = $props();

    $effect(() => colourScheme && map.objs.forEach(mo => geo.get(mo)?.updatePosition()));

    const nonMonsterThingSize = 16;
    // temporary variables for positioning instanced geometry
    const mat = new Matrix4();
    const q = new Quaternion();
    const s = new Vector3();
    const axis = new Vector3(0, 0, 1);

    class RenderSprite {
        constructor(
            readonly idx: number,
            public mo: MapObject,
            private mesh: InstancedMesh,
            private n: number,
        ) {}

        updatePosition() {
            if (this.mo.isMonster) {
                s.set(this.mo.info.radius, this.mo.info.radius, 1);
                this.mesh.setColorAt(this.n, this.mo.isDead ? colourScheme.thing : colourScheme.enemy);
            } else {
                s.set(nonMonsterThingSize, nonMonsterThingSize, 1);
                const colour =
                    (this.mo.info.flags & MFFlags.MF_COUNTITEM) ? colourScheme.item :
                    (this.mo.info.flags & MFFlags.MF_MISSILE) ? colourScheme.enemy :
                    this.mo.type === MapObjectIndex.MT_PLAYER ? colourScheme.thing :
                    this.mo.info.doomednum !== -1 ? colourScheme.thing :
                    colourScheme.flat;
                this.mesh.setColorAt(this.n, colour);
            }
            this.mesh.instanceColor.needsUpdate = true;

            q.setFromAxisAngle(axis, this.mo.direction);
            this.mesh.setMatrixAt(this.n, mat.compose(this.mo.position, q, s));
            this.mesh.instanceMatrix.needsUpdate = true;
        };

        dispose() {
            // We can't actually remove an instanced geometry but we can hide it until something else uses the free slot.
            // We hide by moving it far away or scaling it very tiny (making it effectively invisible)
            s.set(0, 0, 0);
            this.mesh.setMatrixAt(this.n, mat.compose(this.mo.position, q, s));
            this.mesh.instanceMatrix.needsUpdate = true;
        }
    }

    function createSpriteGeometry(material: Material) {
        // What is an ideal chunksize? Chunks are probably better than resizing/re-initializing a large array
        // but would 10,000 be good? 20,000? 1,000? I'm not sure how to measure it.
        const chunkSize = 5_000;

        let thingsMeshes: InstancedMesh[] = [];
        const createChunk = () => {
            const triangle = new Shape()
                .moveTo(-.5, -.7)
                .lineTo(1, 0)
                .lineTo(-.5, .7);
            triangle.holes.push(new Path()
                .moveTo(-.38, -.5)
                .lineTo(.75, 0)
                .lineTo(-.38, .5));

            const geometry = new ShapeGeometry(triangle);
            const mesh = new InstancedMesh(geometry, material, chunkSize);
            mesh.count = 0;
            mesh.frustumCulled = false;
            root.add(mesh);
            return mesh;
        }

        const rmobjs = new Map<number, RenderSprite>();
        const freeSlots: number[] = [];

        const add = (mo: MapObject) => {
            let idx = freeSlots.pop() ?? rmobjs.size;

            let m = Math.floor(idx / chunkSize);
            let n = idx % chunkSize;
            if (n === 0 && idx > 0) {
                // this chunk is full
                thingsMeshes[m - 1].count = chunkSize;
            }
            // create new chunk if needed
            if (thingsMeshes.length === m) {
                thingsMeshes.push(createChunk());
                thingsMeshes = thingsMeshes;
            }
            const mesh = thingsMeshes[m];
            // set count on last chunk (assume everything else stays at chunkSize)
            // NB: count will not decrease because removed items may not be at the end of the list
            mesh.count = Math.max(n + 1, mesh.count);

            const rInfo = new RenderSprite(idx, mo, mesh, n);
            rInfo.updatePosition();
            rmobjs.set(mo.id, rInfo);
            return rInfo;
        }

        const remove = (mo: MapObject) => {
            const rInfo = rmobjs.get(mo.id);
            if (rInfo) {
                rmobjs.delete(rInfo.mo.id);
                freeSlots.push(rInfo.idx);
                rInfo.dispose();
            }
        }

        const get = (mo: MapObject) => rmobjs.get(mo.id);

        const dispose = () => {
            for (const rinfo of rmobjs.values()) {
                rinfo.dispose();
            }
            rmobjs.clear();
            freeSlots.length = 0;
            material.dispose();
        }

        const root = new Object3D();
        root.frustumCulled = false;
        return { add, get, remove, dispose, root };
    }

    const geo = createSpriteGeometry(new LineBasicMaterial());
    onDestroy(geo.dispose);

    const addMobj = (mo: MapObject) => {
        if (mo.info.flags & MFFlags.MF_NOSECTOR) {
            return;
        }
        geo.add(mo);
    }

    onMount(() => map.objs.forEach(addMobj));
    $effect(() => map.events.auto('mobj-added', addMobj)());
    $effect(() => map.events.auto('mobj-updated-position', mo => geo.get(mo)?.updatePosition())());
    $effect(() => map.events.auto('mobj-removed', mo => geo.remove(mo))());
</script>

<T is={geo.root} />
