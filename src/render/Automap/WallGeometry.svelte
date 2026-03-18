<script lang="ts" module>
    // There should be a nicer way for the wallClipper to communicate withe the geometry that a wall
    // has been made visible. I can't really think of one right now though and this is easy to change later.
    const lineEvents = new EventEmitter<{
        ['wall-visible']: [LineDef],
    }>();

    export function buildWallClipper(map: MapData, visibleLines: Set<number>) {
        const posts: { start: number, end: number }[] = [];
        for (let i = 0; i < 48; i++) {
            posts.push({ start: 0, end: 0 });
        }

        const epsilon = 0.00001;
        const bbox = new Box3();
        const box3FromSeg = (seg: Seg) => {
            bbox.min.set(Math.min(seg.x, seg.x + seg.dx), Math.min(seg.y, seg.y + seg.dy), -1);
            bbox.max.set(Math.max(seg.x, seg.x + seg.dx), Math.max(seg.y, seg.y + seg.dy), 1);
            return bbox;
        };
        const box3FromNode = (bounds: Bounds) => {
            bbox.min.set(bounds.left, bounds.top, -1);
            bbox.max.set(bounds.right, bounds.bottom, 1);
            return bbox;
        };

        const v1 = new Vector3();
        const v2 = new Vector3();
        const screenProjection = new Matrix4();
        const frustum = new Frustum();
        return (camera: Camera) => {
            // Like R_RenderBSPNode in r_bsp.c
            screenProjection.identity().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
            frustum.setFromProjectionMatrix(screenProjection);

            // wall clipping
            let endPost = 2;
            posts[0].start = -Infinity;
            posts[0].end = -1;
            posts[1].start = 1;
            posts[1].end = Infinity;
            walkBspTree(map.nodes[map.nodes.length - 1]);

            function clipWall(seg: Seg) {
                if (endPost === 1) {
                    return false; // view is full
                }
                if (!frustum.intersectsBox(box3FromSeg(seg))) {
                    return false; // not visible
                }

                let first = v1.set(seg.x, seg.y, 0).applyMatrix4(screenProjection).x;
                let last = v2.set(seg.x + seg.dx, seg.y + seg.dy, 0).applyMatrix4(screenProjection).x;
                if (last < first && seg.direction > 0) {
                    // the back side of a line needs to be reversed
                    let swap = last;
                    last = first;
                    first = swap;
                }

                if (last < first) {
                    // kind of a hack. For seg endpoints that are off the screen and actually behind the camera (due to
                    // the angle of the wall and angle of the camera), then we still want to clip those so adjust the ends
                    // We use z > 1 to indicate the vertex is behind the camera
                    if (v2.z > 1) last = 1;
                    if (v1.z > 1) first = -1;
                    // if we still don't have a good ordering, the wall must be facing away from the camera so ignore it
                    if (last < first) {
                        return false;
                    }
                }

                const isWindow = seg.linedef.left && (
                    Math.min(seg.linedef.left.sector.zCeil, seg.linedef.right.sector.zCeil)
                    - Math.max(seg.linedef.left.sector.zFloor, seg.linedef.right.sector.zFloor) > 0);
                if (isWindow) {
                    return clipWindow(first, last);
                }
                return clipWallEnds(first, last);
            }

            function clipWallEnds(start: number, end: number) {
                // See R_ClipSolidWallSegment from r_bsp.c
                let idx = 0;
                while (posts[idx].end < start - epsilon) {
                    idx += 1;
                }

                let startVisible = start < posts[idx].start;
                if (startVisible) {
                    if (end < posts[idx].start - epsilon) {
                        // wall is completely visible so insert new post
                        let newPost = endPost;
                        endPost += 1;

                        while (newPost !== idx) {
                            posts[newPost].start = posts[newPost - 1].start;
                            posts[newPost].end = posts[newPost - 1].end;
                            newPost -= 1;
                        }
                        posts[newPost].start = start;
                        posts[newPost].end = end;
                        return true;
                    }

                    posts[idx].start = start;
                }
                // wall end is before post end so no need to change posts
                if (end <= posts[idx].end) {
                    return startVisible;
                }

                let adjustEnd = true;
                let nextPost = idx;
                while (end >= posts[nextPost + 1].start - epsilon) {
                    // a wall fragment between posts
                    nextPost += 1;
                    if (end <= posts[nextPost].end) {
                        // wall is contained in next post, adjust the post size
                        posts[idx].end = posts[nextPost].end;
                        adjustEnd = false;
                        break;
                    }
                }
                if (adjustEnd) {
                    posts[idx].end = end;
                }

                // post extended past the end of one post
                if (nextPost === idx) {
                    return true;
                }
                while (nextPost++ !== endPost) {
                    // remove post
                    idx += 1;
                    posts[idx].start = posts[nextPost].start;
                    posts[idx].end = posts[nextPost].end;
                }
                endPost = idx;
                return true;
            }

            function clipWindow(start: number, end: number) {
                // Like R_ClipPassWallSegment from r_bsp.c which is similar to clipWallEnds but it doesn't update clip posts
                let idx = 0;
                while (posts[idx].end < start - epsilon) {
                    idx += 1;
                }
                return start < posts[idx].start || end > posts[idx].end;
            }

            function walkBspTree(node: TreeNode | SubSector) {
                if (endPost === 1) {
                    return;
                }
                if ('segs' in node) {
                    for (const seg of node.segs) {
                        if (clipWall(seg)) {
                            visibleLines.add(seg.linedef.num);
                            lineEvents.emit('wall-visible', seg.linedef);
                        }
                    }
                    return;
                }

                const side = signedLineDistance(node, camera.position);
                if (side <= 0) {
                    walkBspTree(node.childLeft);
                    if (frustum.intersectsBox(box3FromNode(node.boundsRight))) {
                        walkBspTree(node.childRight);
                    }
                } else {
                    walkBspTree(node.childRight);
                    if (frustum.intersectsBox(box3FromNode(node.boundsLeft))) {
                        walkBspTree(node.childLeft);
                    }
                }
            }
        }
    }
</script>
<script lang="ts">
    import { Box3, BufferGeometry, Camera, Frustum, LineSegments, Matrix4, Vector3 } from "three";
    import { T } from "@threlte/core";
    import { MapData, MapRuntime, type Bounds, type Seg, signedLineDistance, type SubSector, type TreeNode, type LineDef, type Sector } from "../../doom";
    import { LineMaterial, LineSegmentsGeometry } from 'three/examples/jsm/Addons';
    import { EventEmitter } from "../../doom/events";
    import type { AutomapColourScheme } from "./Root.svelte";

    interface Props {
        map: MapRuntime;
        colourScheme: AutomapColourScheme
        visLevel: number;
    }
    let { map, visLevel, colourScheme }: Props = $props();

    const automapSecret = 0x0020;
    const automapHide = 0x0080;
    const automapShow = 0x0100;

    // visibility: 2 means visible (can be forced by cheat code), 1 is for computer map, 0 not visible
    // also palette[112] for found secrets? Game state doesn't currently track that anyway
    const colourLine = (visibility: number, ld: LineDef) =>
            (visibility === 0 || (ld.flags & automapHide && visibility < 2)) ? colourScheme.background :
            visibility === 1 ? colourScheme.unseen :
            (!ld.left || ld.flags & automapSecret) ? colourScheme.wall :
            (ld.left && ld.left.sector.zFloor === ld.left.sector.zCeil) ? colourScheme.closed :
            (ld.right.sector.type === 9 || ld.left.sector.type === 9) ? colourScheme.secret :
            (ld.left.sector.zFloor !== ld.right.sector.zFloor) ? colourScheme.fdwall :
            (ld.left.sector.zCeil !== ld.right.sector.zCeil) ? colourScheme.cdwall :
            visLevel > 0 ? colourScheme.flat :
            colourScheme.background;

    type MapUpdater = () => void;
    const linedefUpdaters = new Map<number, MapUpdater>();
    const sectorZChanges = new Map<number, MapUpdater[]>();
    const appendUpdater = (map: typeof sectorZChanges, sector: Sector | undefined, updater: MapUpdater) => {
        if (!sector) {
            return;
        }
        const list = map.get(sector.num) ?? [];
        list.push(updater);
        map.set(sector.num, list);
    }

    const mapLinedefs = $derived(map.data.linedefs);
    const vertexColours = $derived(new Float32Array((3 + 3) * mapLinedefs.length));
    const points = $derived(mapLinedefs.map((ld, index) => {
        const updater = () => {
            const visibility = (ld.flags & automapShow) || map.automap.lines.has(ld.num) ? 2 : visLevel;
            const colour = colourLine(visibility, ld);

            vertexColours[index * 6 + 0] = vertexColours[index * 6 + 3] = colour.r;
            vertexColours[index * 6 + 1] = vertexColours[index * 6 + 4] = colour.g;
            vertexColours[index * 6 + 2] = vertexColours[index * 6 + 5] = colour.b;
            geometry.setColors(vertexColours);
        };
        linedefUpdaters.set(ld.num, updater);

        appendUpdater(sectorZChanges, ld.right.sector, updater);
        appendUpdater(sectorZChanges, ld.left?.sector, updater);

        return [new Vector3(ld.x, ld.y, 0), new Vector3(ld.x + ld.dx, ld.y + ld.dy, 0)];
    }).flat());

    const linedefUpdated = (ld: LineDef) => linedefUpdaters.get(ld.num)?.();
    $effect(() => lineEvents.auto('wall-visible', linedefUpdated)());
    const updateSectorZ = (sector: Sector) => sectorZChanges.get(sector.num)?.forEach(fn => fn());
    $effect(() => map.events.auto('sector-z', updateSectorZ)());

    const geometry = $derived(new LineSegmentsGeometry().fromLineSegments(new LineSegments(new BufferGeometry().setFromPoints(points))));
    $effect(() => {
        if (map || visLevel) {
            map.data.linedefs.forEach(linedefUpdated);
        }
    });

    const material = new LineMaterial({ vertexColors: true });
</script>

<T.LineSegments2 {geometry} {material} />
