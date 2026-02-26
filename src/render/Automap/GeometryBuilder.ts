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
    mapUpdater = mapGeometryUpdater(mapRuntime.game.wad.palettes[0]);
    pendingUpdates.forEach(fn => fn(mapUpdater));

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
    return { geometry, material, dispose };
}

type MapGeometryUpdater = ReturnType<typeof mapGeometryUpdater>;
type MapUpdater = (m: MapGeometryUpdater) => void;
function mapGeometryUpdater(palette: Palette) {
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

        let end = (info.vertexCount + info.vertexOffset) * 2;
        for (let i = info.vertexOffset * 2; i < end; i += 2) {
            // visibility: 2 means visible, 0 not visible. (1 is used for computer map walls and is computed in the shader)
            info.geom.attributes.doomMap.array[i + 0] = (ld.flags & automapShow) ? 2 : 0;
            info.geom.attributes.doomMap.array[i + 1] = colour.getHex(LinearSRGBColorSpace);
        }
        info.geom.attributes.doomMap.needsUpdate = true;
    };
    return { updateWallColour };
}
