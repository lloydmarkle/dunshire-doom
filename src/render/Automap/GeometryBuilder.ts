import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils';
import { Box3, BufferAttribute, Camera, Frustum, IntType, LinearSRGBColorSpace, Matrix4, PlaneGeometry, ShaderMaterial, Vector3, type BufferGeometry } from "three";
import { HALF_PI, lineLength, MapData, MapRuntime, type Bounds, type Seg, signedLineDistance, type SubSector, type TreeNode, type Line, type LineDef, type Palette, type Sector, type Vertex } from "../../doom";

const automapSecret = 0x0020;
const automapHide = 0x0080;
const automapShow = 0x0100;

const int32BufferFrom = (items: number[], vertexCount: number) => {
    const array = new Int32Array(items.length * vertexCount);
    for (let i = 0; i < vertexCount * items.length; i += items.length) {
        for (let j = 0; j < items.length; j++) {
            array[i + j] = items[j];
        }
    }
    const attr = new BufferAttribute(array, items.length);
    attr.gpuType = IntType;
    return attr;
}

type GeoInfo = { vertexOffset: number, vertexCount: number, geom: BufferGeometry };
function geometryBuilder() {
    let geoInfo: GeoInfo[] = [];
    let numVertex = 0;

    // Since everything is a plane, how much better would instanced geometry be a much b?
    // Or maybe LineSegmentsGeometry?
    const addWallGeometry = (length: number, mid: Vertex, angle: number) => {
        const geom = new PlaneGeometry(2, length);
        geom.rotateZ(angle - HALF_PI);
        geom.translate(mid.x, mid.y, 0);
        const vertexCount = geom.attributes.position.count;
        const vertexOffset = numVertex;
        numVertex += vertexCount;

        geom.setAttribute('doomMap', int32BufferFrom([0, 0], vertexCount));
        geoInfo.push({ vertexCount, vertexOffset, geom });
        return geoInfo[geoInfo.length - 1];
    };

    const emptyPlane = () => new PlaneGeometry(0, 0)
        .setAttribute('doomMap', int32BufferFrom([0, 0], 4));
    function build(name: string) {
        // NB: BufferGeometryUtils.mergeGeometries() fails if array is empty
        const geometry = geoInfo.length ? BufferGeometryUtils.mergeGeometries(geoInfo.map(e => e.geom)) : emptyPlane();
        geoInfo.forEach(e => e.geom = geometry);
        geometry.name = name;
        return geometry;
    }

    return { addWallGeometry, build };
}

function mapGeometryBuilder() {
    const geoBuilder = geometryBuilder();
    const midpoint = (() => {
        const v = { x: 0, y: 0 };
        return (ld: Line) => {
            v.x = ld.x + ld.dx * 0.5;
            v.y = ld.y + ld.dy * 0.5;
            return v;
        };
    })();

    const addLinedef = (ld: LineDef): MapUpdater => {
        const length = lineLength(ld);
        if (length === 0) {
            return () => {};
        }

        const angle = Math.atan2(ld.dy, ld.dx);
        let geo = geoBuilder.addWallGeometry(length, midpoint(ld), angle);
        return m => m.updateWallColour(geo, ld);
    };

    const build = () => geoBuilder.build('map');

    return { addLinedef, build };
}

export function buildMapGeometry(mapRuntime: MapRuntime) {
    // Geometry updates happen on the merged geometry but it's more efficient to merge the geometries
    // once. With this little structure, we keep track of all the pending changes to apply them when
    // the geometry has been created.
    let pendingUpdates: MapUpdater[] = [];
    let mapUpdater: MapGeometryUpdater = {
        updateWallColour: (idx, ld) => pendingUpdates.push(m => m.updateWallColour(idx, ld)),
    };

    const mapBuilder = mapGeometryBuilder();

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

    for (const ld of mapRuntime.data.linedefs) {
        if (ld.flags & automapHide) {
            continue;
        }
        const updater = mapBuilder.addLinedef(ld);
        linedefUpdaters.set(ld.num, updater);

        appendUpdater(sectorZChanges, ld.right.sector, updater);
        appendUpdater(sectorZChanges, ld.left?.sector, updater);
    }

    // We subscribe to a property change events so keep track of unsubscribes
    // so we don't leak memory in HMR situation (or when reloading a map)
    let disposables: (() => void)[] = [];

    const updateLinedef = (line: LineDef) => linedefUpdaters.get(line.num)?.(mapUpdater);
    disposables.push(mapRuntime.events.auto('wall-texture', updateLinedef)());

    const updateSectorZ = (sector: Sector) => sectorZChanges.get(sector.num)?.forEach(fn => fn(mapUpdater));
    disposables.push(mapRuntime.events.auto('sector-z', updateSectorZ)());

    mapRuntime.data.sectors.forEach(sector => updateSectorZ(sector));

    const geometry = mapBuilder.build();
    const clipper = buildClipper(mapRuntime.data, mapRuntime.automapLines, updateLinedef);
    mapUpdater = mapGeometryUpdater(mapRuntime.game.wad.palettes[0], mapRuntime.automapLines);
    pendingUpdates.forEach(fn => fn(mapUpdater));

    const resetLineVisibleState = () => {
        mapRuntime.data.linedefs.forEach(updateLinedef);
    }

    const material = new ShaderMaterial({
        uniforms: {
            visLevel: { value: 0 },
        },
        vertexShader: `
        #include <common>
        uniform int visLevel;
        attribute ivec2 doomMap;
        varying vec4 vColor;
        void main() {
            int vis = doomMap.x - visLevel;
            if (vis > 0) {
                int c = vis > 1 ? doomMap.y : 0x404040;
                vColor = vec4(
                    float((c >> 16) & 0xff),
                    float((c >> 8) & 0xff),
                    float((c >> 0) & 0xff), 255.0) / 255.0;
            } else {
                vColor = vec4(0.0);
            }
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: `
        varying vec4 vColor;
        void main() {
            gl_FragColor = vColor;
        }`,
    });
    disposables.push(() => material.dispose());

    const dispose = () => disposables.forEach(fn => fn());
    return { geometry, material, clipper, resetLineVisibleState, dispose };
}

type MapGeometryUpdater = ReturnType<typeof mapGeometryUpdater>;
type MapUpdater = (m: MapGeometryUpdater) => void;
function mapGeometryUpdater(palette: Palette, visibleLines: Set<number>) {
    const updateWallColour = (info: GeoInfo, ld: LineDef) => {
        // also palette[112] for found secrets? Game state doesn't currently track that anyway
        const colour =
            (ld.flags & automapSecret) ? palette[176] :
            (ld.left && ld.left.sector.zFloor === ld.left.sector.zCeil) ? palette[209] :
            ld.right.sector.type === 9 || ld.left?.sector.type === 9 ? palette[254] :
            !ld.left ? palette[176] :
            (ld.left.sector.zFloor !== ld.right.sector.zFloor) ? palette[64] :
            (ld.left.sector.zCeil !== ld.right.sector.zCeil) ? palette[231] :
            palette[96];

        // visibility: 2 means visible, 0 not visible. (1 is used for computer map walls and is computed in the shader)
        const visible = (ld.flags & automapShow) || visibleLines.has(ld.num) ? 2 : 0;
        let end = (info.vertexCount + info.vertexOffset) * 2;
        for (let i = info.vertexOffset * 2; i < end; i += 2) {
            info.geom.attributes.doomMap.array[i + 0] = visible;
            info.geom.attributes.doomMap.array[i + 1] = colour.getHex(LinearSRGBColorSpace);
        }
        info.geom.attributes.doomMap.needsUpdate = true;
    };
    return { updateWallColour };
}

function buildClipper(map: MapData, visibleLines: Set<number>, fn: (line: LineDef) => void) {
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
                        fn(seg.linedef);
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