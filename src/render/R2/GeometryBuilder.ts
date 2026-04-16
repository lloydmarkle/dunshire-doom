import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils';
import { BufferAttribute, FloatType, IntType, PlaneGeometry, type BufferGeometry } from "three";
import { TransparentWindowTexture, type MapTextureAtlas } from "./TextureAtlas";
import { HALF_PI, lineLength, MapRuntime, type LineDef, type Sector, type SideDef, type Vertex, type WallTextureType } from "../../doom";
import type { RenderSector } from '../RenderData';
import { inspectorAttributeName } from './MapMeshMaterial';
import { maxZ } from '../../doom/specials';

// https://github.com/mrdoob/three.js/issues/17361
function flipWindingOrder(geometry: BufferGeometry) {
    const index = geometry.index.array;
    for (let i = 0, end = index.length / 3; i < end; i++) {
      const x = index[i * 3];
      index[i * 3] = index[i * 3 + 2];
      index[i * 3 + 2] = x;
    }
    geometry.index.needsUpdate = true;

    // flip normals (for lighting)
    for (let i = 0; i < geometry.attributes.normal.array.length; i++) {
        geometry.attributes.normal.array[i] *= -1;
    }
    geometry.attributes.normal.needsUpdate = true;
}

const floatBufferFrom = (items: number[], vertexCount: number) => {
    const array = new Float32Array(items.length * vertexCount);
    for (let i = 0; i < vertexCount * items.length; i += items.length) {
        for (let j = 0; j < items.length; j++) {
            array[i + j] = items[j];
        }
    }
    const attr = new BufferAttribute(array, items.length);
    attr.gpuType = FloatType;
    return attr;
}
const sInt16BufferFrom = (items: number[], vertexCount: number) => {
    const array = new Int16Array(items.length * vertexCount);
    for (let i = 0; i < vertexCount * items.length; i += items.length) {
        for (let j = 0; j < items.length; j++) {
            array[i + j] = items[j];
        }
    }
    const attr = new BufferAttribute(array, items.length);
    attr.gpuType = IntType;
    return attr;
}
export const int16BufferFrom = (items: number[], vertexCount: number) => {
    const array = new Uint16Array(items.length * vertexCount);
    for (let i = 0; i < vertexCount * items.length; i += items.length) {
        for (let j = 0; j < items.length; j++) {
            array[i + j] = items[j];
        }
    }
    const attr = new BufferAttribute(array, items.length);
    attr.gpuType = IntType;
    return attr;
}

type GeoInfo = { vertexOffset: number, vertexCount: number, geom: BufferGeometry, lastYOffset: number };
export function geometryBuilder() {
    let geoInfo: GeoInfo[] = [];
    let numVertex = 0;

    const commonAttributes = (geom: BufferGeometry, sectorNum: number, vertexCount: number) =>
        geom.setAttribute('texN', int16BufferFrom([0, 0], vertexCount))
            .setAttribute('doomLight', int16BufferFrom([sectorNum], vertexCount))
            .setAttribute('doomOffset', sInt16BufferFrom([0, 0], vertexCount))
            .setAttribute('doomMotion', floatBufferFrom([0, 0, 0], vertexCount));

    const addWallGeometry = (width: number, height: number, mid: Vertex, top: number, angle: number, sectorNum: number) => {
        const geom = new PlaneGeometry(width, height);
        geom.rotateX(HALF_PI);
        geom.rotateZ(angle);
        geom.translate(mid.x, mid.y, top - height * .5);
        const vertexCount = geom.attributes.position.count;
        const vertexOffset = numVertex;
        numVertex += vertexCount;

        commonAttributes(geom, sectorNum, vertexCount)
            .setAttribute(inspectorAttributeName, int16BufferFrom([0, 0], vertexCount));
        geoInfo.push({ vertexCount, vertexOffset, geom, lastYOffset: 0 });
        return geoInfo[geoInfo.length - 1];
    };

    const addFlatGeometry = (geom: BufferGeometry, sectorNum: number) => {
        const vertexCount = geom.attributes.position.count;
        const vertexOffset = numVertex;
        numVertex += vertexCount;

        for (let i = 0; i < geom.attributes.uv.array.length; i++) {
            geom.attributes.uv.array[i] /= 64;
        }
        commonAttributes(geom, sectorNum, vertexCount)
            .setAttribute(inspectorAttributeName, int16BufferFrom([1, sectorNum], vertexCount));
        geoInfo.push({ vertexCount, vertexOffset, geom, lastYOffset: 0 });
        return geoInfo[geoInfo.length - 1];
    };

    const emptyPlane = () => commonAttributes(new PlaneGeometry(0, 0), 0, 4)
        .setAttribute(inspectorAttributeName, int16BufferFrom([0, 0], 4));
    function build(name: string) {
        // NB: BufferGeometryUtils.mergeGeometries() fails if array is empty
        const geometry = geoInfo.length ? BufferGeometryUtils.mergeGeometries(geoInfo.map(e => e.geom)) : emptyPlane();
        geoInfo.forEach(e => e.geom = geometry);
        geometry.name = name;
        return geometry;
    }

    return { addWallGeometry, addFlatGeometry, build };
}

const chooseTexture = (ld: LineDef, type: WallTextureType, useFront = true) => {
    if (ld.transparentWindowHack) {
        return TransparentWindowTexture.TextureName;
    }
    const textureR = ld.right[type];
    if (!ld.left) {
        return textureR;
    }
    const textureL = ld.left[type];
    const isSky = ld.right.sector.ceilFlat === 'F_SKY1' || ld.left?.sector?.ceilFlat === 'F_SKY1';
    // Some spots in the game benefit from falling back to right texture (if left doesn't exist) and vice versa. Others do not.
    // We're basically using a rule that:
    // 1) if the thing is in the sky, don't fallback and therefore show sky instead. See Sector 12 of DOOM2 MAP26
    // 2) if it's not sky, use the left texture if right doesn't exist and vice-versa. See the teleports all around DOOM2 MAP29.
    return isSky ? (useFront ? textureR : textureL) :
        useFront ? (textureR ?? textureL) : (textureL ?? textureR);
};

function mapGeometryBuilder(textures: MapTextureAtlas) {
    const geoBuilder = geometryBuilder();
    const skyBuilder = geometryBuilder();
    const translucencyBuilder = geometryBuilder();

    const applyWallAttributes = (ld: LineDef, geo: BufferGeometry) =>
        geo.setAttribute(inspectorAttributeName, int16BufferFrom([0, ld.num], geo.attributes.position.count));

    const createLinedefGeometries = (ld: LineDef, width: number, position: Vertex, angle: number, skyHack = false) => {
        let builder = geoBuilder;

        // these values don't matter because they get reset by the linedef updaters before being rendered
        const top = 1;
        const height = 0;

        let geos: [GeoInfo, GeoInfo, GeoInfo, GeoInfo] = [null, null, null, null];
        if (!ld.left) {
            geos[0] = builder.addWallGeometry(width, height, position, top, angle, ld.right.sector.num);
            applyWallAttributes(ld, geos[0].geom);
            return geos;
        }

        // two-sided so we create a top
        if (ld.transparentWindowHack) {
            builder = translucencyBuilder;
        }
        if (!skyHack && (ld.right.upper || ld.left.upper || ld.transparentWindowHack)) {
            geos[0] = builder.addWallGeometry(width, height, position, top, angle, ld.right.sector.num);
            applyWallAttributes(ld, geos[0].geom);
        }
        // and bottom
        if (ld.right.lower || ld.left.lower || ld.transparentWindowHack) {
            geos[1] = builder.addWallGeometry(width, height, position, top, angle, ld.right.sector.num);
            applyWallAttributes(ld, geos[1].geom);
        }
        // and middle(s) (NOTE: only middles support special 260 transparency)
        if (ld.special === 260) {
            builder = translucencyBuilder;
        }
        if (ld.left.middle) {
            geos[2] = builder.addWallGeometry(width, height, position, top, angle + Math.PI, ld.left.sector.num);
            applyWallAttributes(ld, geos[2].geom);
        }
        if (ld.right.middle) {
            geos[3] = builder.addWallGeometry(width, height, position, top, angle, ld.right.sector.num);
            applyWallAttributes(ld, geos[3].geom);
        }
        return geos;
    };

    // the code reads easier if we always compare partition
    const unused = [-maxZ, maxZ];
    const floorCeil = (partition: 'A' | 'B' | 'C', side: SideDef) => {
        const sector = side.sector;
        const control = side.sector.transfer?.right.sector;
        return (
            partition === 'A' ? [control?.zCeil ?? sector.zCeil, sector.skyHeight ?? sector.zCeil] :
            partition === 'B' ? [control?.zFloor ?? sector.zFloor, control?.zCeil ?? sector.zCeil] :
            partition === 'C' ? [sector.zFloor, control?.zFloor ?? sector.zFloor] : unused
        );
    }

    // TODO: the number of parameters feels wild. This was added for transfer sectors but... can we do better?
    // Honestly, I don't love how linedef geometry is computed but I don't have great ideas to improve it at the moment.
    type VerticalSegmentUpdater = (m: MapGeometryUpdater, idx: GeoInfo, faceFront: boolean, textureName: string, top: number, height: number, sector: Sector, xOffset: number, yOffset: number, flipWall: boolean) => void;
    const create2SidedLinedefUpdater = (ld: LineDef, partition: 'A' | 'B' | 'C', geos: ReturnType<typeof createLinedefGeometries>, updateSection: VerticalSegmentUpdater): MapUpdater => {
        let upperLastFront = true;
        let lowerLastFront = true;
        const [upperIdx, lowerIdx, midLeftIdx, midRightIdx] = geos;
        return m => {
            const [rFloor, rCeil] = floorCeil(partition, ld.right);
            const [lFloor, lCeil] = floorCeil(partition, ld.left);

            // texture alignment info https://doomwiki.org/wiki/Texture_alignment
            // the code for aligning each wall type is inside each block
            if (upperIdx) {
                const useFront = lCeil < rCeil || (upperLastFront && lCeil === rCeil);
                const side = useFront ? ld.right : ld.left;
                const top = Math.max(lCeil, rCeil);
                const height = Math.abs(lCeil - rCeil);
                const bottom = top - height;
                const clipBottom = Math.max(useFront ? rFloor : lFloor, bottom);
                const unpegged = Boolean(ld.flags & 0x0008)
                const yOffset = side.yOffset.initial + (unpegged ? bottom - clipBottom : -height);
                updateSection(m, upperIdx, useFront, chooseTexture(ld, 'upper', useFront), top, clipBottom, side.sector, side.xOffset.initial, yOffset, upperLastFront !== useFront);
                upperLastFront = useFront;
            }
            if (lowerIdx) {
                const useFront = rFloor < lFloor || (lowerLastFront && rFloor === lFloor);
                const side = useFront ? ld.right : ld.left;
                const top = Math.max(lFloor, rFloor);
                const clippedTop = Math.min(useFront ? lCeil : rCeil, top);
                const bottom = clippedTop - Math.abs(rFloor - lFloor);
                const pegged = !Boolean(ld.flags & 0x0010);
                const yOffset = side.yOffset.initial + (pegged ? 0 : (side.sector.skyHeight ?? side.sector.zCeil) - top) + (top - clippedTop);
                updateSection(m, lowerIdx, useFront, chooseTexture(ld, 'lower', useFront), clippedTop, bottom, side.sector, side.xOffset.initial, yOffset, lowerLastFront !== useFront);
                lowerLastFront = useFront;
            }

            // A bunch of test cases for transfer sectors...
            // http://localhost:5173/#wad=doom2&wad=sunder+2512&skill=4&map=MAP21&player-x=8996.02&player-y=4298.59&player-z=-1100.18&player-aim=-0.20&player-dir=40.94
            // For example, the green bars in Sundar map 20 need originalZFloor for top:
            // http://localhost:5173/#wad=doom2&wad=sunder+2512&skill=4&map=MAP20&player-x=-8702.78&player-y=3756.88&player-z=179.72&player-aim=-0.07&player-dir=2.63
            // While the rev cages in profanepromiseland are clipped by the transfer zFloor
            // http://localhost:5173/#wad=doom2&wad=profanepromiseland&skill=4&map=MAP01&player-x=-2480.63&player-y=-2639.95&player-z=375.95&player-aim=-0.17&player-dir=8.60
            // Some other helpful test cases for middle texture offset
            // http://localhost:5173/#wad=doom2&wad=sunder+2512&skill=4&map=MAP20&player-x=-6510.42&player-y=4220.05&player-z=386.38&player-aim=-0.21&player-dir=-1.06
            // http://localhost:5173/#wad=doom2&wad=profanepromiseland&skill=4&map=MAP01&player-x=-10019.15&player-y=5704.81&player-z=-147.16&player-aim=-0.06&player-dir=2.49
            // http://localhost:5173/#wad=doom2&wad=pd2&skill=4&map=MAP01&player-x=-10.00&player-y=1443.62&player-z=-62.79&player-aim=-0.05&player-dir=2.72
            // http://localhost:5173/#wad=tnt&skill=4&map=MAP02&player-x=1010.24&player-y=1008.64&player-z=-98.99&player-aim=-0.01&player-dir=-3.67
            // This was tricky to figure out!
            const originalZFloor = Math.max(ld.left.sector.zFloor, ld.right.sector.zFloor);
            const originalZCeil = Math.min(ld.left.sector.zCeil, ld.right.sector.zCeil);
            function updateMiddle(idx: GeoInfo, side: SideDef) {
                const frontSide = side === ld.right;
                const textureName = chooseTexture(ld, 'middle', frontSide);
                const pic = textures.wallTexture(textureName)[1];
                const pegTop = !Boolean(ld.flags & 0x0010);
                const top = pegTop ?
                    originalZCeil + side.yOffset.val :
                    // lower unpegged sticks to the ground
                    originalZFloor + pic.height + side.yOffset.val;
                const clippedTop = Math.min(Math.min(lCeil, rCeil), top);
                const yOffset = top - clippedTop;
                // double sided linedefs (generally for semi-transparent textures like gates/fences) do not repeat vertically
                // so clip by pic height or top/floor gap
                const bottom = clippedTop - Math.max(0, Math.min(pic.height - yOffset, clippedTop - Math.max(rFloor, lFloor)));
                updateSection(m, idx, frontSide, textureName, clippedTop, bottom, side.sector, side.xOffset.initial, yOffset, false);
            }
            if (midLeftIdx) {
                updateMiddle(midLeftIdx, ld.left);
            }
            if (midRightIdx) {
                updateMiddle(midRightIdx, ld.right);
            }
        };
    };

    const transferLindefUpdater = (ld: LineDef, width: number, mid: Vertex, angle: number, skyHack: boolean): MapUpdater => {
        const updateWallGeometry =
            (partition: 'A' | 'B' | 'C'): VerticalSegmentUpdater =>
            (m, idx, face, textureName, top, bottom, sector, xOffset, yOffset, flipWall) => {
                const control = sector.transfer?.right.sector;
                let clipTop = top;
                let clipBottom = bottom;
                switch (partition) {
                    case 'A':
                        clipTop = Math.min(sector.skyHeight ?? sector.zCeil, top);
                        clipBottom = Math.max(control?.zCeil ?? sector.zCeil, bottom);
                        sector = control ?? sector;
                        break;
                    case 'B':
                        clipTop = Math.min(control?.zCeil ?? sector.zCeil, top);
                        clipBottom = Math.max(control?.zFloor ?? sector.zFloor, bottom);
                        break;
                    case 'C':
                        clipTop = Math.min(control?.zFloor ?? sector.zFloor, top);
                        clipBottom = Math.max(sector.zFloor, bottom);
                        sector = control ?? sector;
                        break;
                }
                m.updateWall(idx, ld, face, textureName, width, clipTop, clipBottom, xOffset, yOffset);
                if (flipWall) {
                    m.flipWallFace(idx, sector.num);
                } else {
                    m.applyLightLevel(idx, sector.num);
                }
            };

        // create geometries for the A, B, C partitions created from transfer sectors and then clip the walls into
        // those partitions during update. It's not pretty... but it works.
        if (!ld.left) {
            const [partitionA] = createLinedefGeometries(ld, width, mid, angle);
            const [partitionB] = createLinedefGeometries(ld, width, mid, angle);
            const [partitionC] = createLinedefGeometries(ld, width, mid, angle);
            return m => {
                const controlSec = ld.right.sector.transfer.right.sector;
                const textureName = chooseTexture(ld, 'middle');
                const top = Math.max(ld.right.sector.zCeil, controlSec.zCeil);
                const bottom = Math.min(ld.right.sector.zFloor, controlSec.zFloor);
                updateWallGeometry('A')(m, partitionA, true, textureName, top, bottom, ld.right.sector, ld.right.xOffset.initial, ld.right.xOffset.initial, false);
                updateWallGeometry('B')(m, partitionB, true, textureName, top, bottom, ld.right.sector, ld.right.xOffset.initial, ld.right.xOffset.initial, false);
                updateWallGeometry('C')(m, partitionC, true, textureName, top, bottom, ld.right.sector, ld.right.xOffset.initial, ld.right.xOffset.initial, false);
            };
        }

        const partitionA = createLinedefGeometries(ld, width, mid, angle, skyHack);
        const partitionB = createLinedefGeometries(ld, width, mid, angle, skyHack);
        const partitionC = createLinedefGeometries(ld, width, mid, angle, skyHack);
        const updateA = create2SidedLinedefUpdater(ld, 'A', partitionA, updateWallGeometry('A'));
        const updateB = create2SidedLinedefUpdater(ld, 'B', partitionB, updateWallGeometry('B'));
        const updateC = create2SidedLinedefUpdater(ld, 'C', partitionC, updateWallGeometry('C'));
        return m => {
            updateA(m);
            updateB(m);
            updateC(m);
        }
    };

    const addLinedef = (ld: LineDef): MapUpdater => {
        const width = lineLength(ld);
        if (width === 0) {
            return () => {};
        }

        const angle = Math.atan2(ld.dy, ld.dx);
        const mid = {
            x: ld.x + ld.dx * 0.5,
            y: ld.y + ld.dy * 0.5,
        };

        // Sky Hack! https://doomwiki.org/wiki/Sky_hack
        // Detect the skyhack is simple but how it's handled is... messy. How it
        // works is:
        // (1) we set render order to 1 for everything non-sky
        // (2) put extra walls from top of line to sky with (renderOrder=0, writeColor=false, and writeDepth=true)
        //   to occlude geometry behind them
        //
        // These extra walls are mostly fine but not perfect. If you go close to an edge and look toward the bunker thing
        // you can see part of the walls occluded which shouldn't be. Interestingly you can see the same thing in gzDoom
        //
        // See also E3M6 https://doomwiki.org/wiki/File:E3m6_three.PNG
        // NOTE: DON'T use transfer lindef when checking for sky!!
        const needSkyWall = ld.right.sector.ceilFlat === 'F_SKY1';
        const skyHack = (ld.left?.sector.ceilFlat === 'F_SKY1' && needSkyWall);
        const skyHeight = ld.right.sector.skyHeight;
        if (needSkyWall && !skyHack) {
            const idx = skyBuilder.addWallGeometry(width, skyHeight - ld.right.sector.zCeil, mid, skyHeight, angle, 0);
            idx.geom.setAttribute(inspectorAttributeName, int16BufferFrom([1, ld.num], idx.geom.attributes.position.count));
        }

        if (ld.right.sector.transfer || ld.left?.sector.transfer) {
            return transferLindefUpdater(ld, width, mid, angle, skyHack);
        }

        if (!ld.left) {
            const [idx] = createLinedefGeometries(ld, width, mid, angle);
            return m => {
                const yOffset = ld.right.yOffset.initial + (ld.flags & 0x0010 ? ld.right.sector.zFloor - ld.right.sector.zCeil : 0);
                m.updateWall(idx, ld, true, chooseTexture(ld, 'middle'), width, ld.right.sector.zCeil, ld.right.sector.zFloor, ld.right.xOffset.initial, yOffset);
            };
        }
        const update2SidedWall: VerticalSegmentUpdater = (m, idx, faceFront, textureName, top, bottom, sector, xOffset, yOffset, flipWall) => {
            m.updateWall(idx, ld, faceFront, textureName, width, top, bottom, xOffset, yOffset);
            if (flipWall) {
                m.flipWallFace(idx, sector.num);
            }
        };
        return create2SidedLinedefUpdater(ld, 'B', createLinedefGeometries(ld, width, mid, angle, skyHack), update2SidedWall);
    };

    const applySectorSpecials = (rs: RenderSector, geo: BufferGeometry, ceiling: boolean) => {
        const scrollers = ceiling
            ? (rs.sector.scrollers ?? []).filter(e => e.linedef.special === 250)
            : (rs.sector.scrollers ?? []).filter(e => e.linedef.special !== 250);
        const dx = scrollers.reduce((dx, scroller) => dx += scroller.scrollSpeed.dx, 0);
        const dy = scrollers.reduce((dy, scroller) => dy += scroller.scrollSpeed.dy, 0);
        for (let i = 0; i < geo.attributes.position.count; i++) {
            // draw floors/ceilings with direction flipped!!
            geo.attributes.doomOffset.array[i * 2 + 0] += -dx;
            geo.attributes.doomOffset.array[i * 2 + 1] += -dy;
        }
    };

    const flatBuilder = (flatName: string) => flatName === 'F_SKY1' ? skyBuilder : geoBuilder;

    type FloorCeilingPair = [GeoInfo, GeoInfo]
    const addSector = (rs: RenderSector): [FloorCeilingPair, GeoInfo[], [FloorCeilingPair, FloorCeilingPair]] => {
        const floorGeo = rs.geometry.clone();
        const floorLight = rs.sector.floorLightTransfer?.right?.sector?.num ?? rs.sector.num;
        const floor = flatBuilder(rs.sector.floorFlat).addFlatGeometry(floorGeo, floorLight);
        applySectorSpecials(rs, floorGeo, false);

        const ceilGeo = rs.geometry.clone();
        // flip over triangles for ceiling
        flipWindingOrder(ceilGeo);
        const ceilLight = rs.sector.ceilLightTransfer?.right?.sector?.num ?? rs.sector.num;
        const ceil = flatBuilder(rs.sector.ceilFlat).addFlatGeometry(ceilGeo.clone(), ceilLight);
        applySectorSpecials(rs, ceil.geom, true);

        let extras: GeoInfo[] = [];
        for (const extra of rs.extraFlats) {
            const geo = extra.geometry.clone();
            if (extra.ceil) {
                flipWindingOrder(geo);
            }
            const flat = extra.ceil ? extra.flatSector.ceilFlat : extra.flatSector.floorFlat;
            extras.push(flatBuilder(flat).addFlatGeometry(geo, extra.lightSector.num));
            applySectorSpecials(rs, geo, extra.ceil);
        }

        let transfers: [FloorCeilingPair, FloorCeilingPair] = null;
        if (rs.sector.transfer) {
            // create two pairs of extra floor/ceil. Depending on floor and ceiling height of transfer sector
            // and original sector, these won't always be visible but it's more expensive to create a new geometry later
            const transferSec = rs.sector.transfer.right.sector;

            const topCeiling = flatBuilder(transferSec.ceilFlat).addFlatGeometry(ceilGeo.clone(), transferSec.num);
            const topFloor = flatBuilder(transferSec.floorFlat).addFlatGeometry(rs.geometry.clone(), transferSec.num);
            const bottomCeiling = flatBuilder(transferSec.ceilFlat).addFlatGeometry(ceilGeo.clone(), transferSec.num);
            const bottomFloor = flatBuilder(transferSec.floorFlat).addFlatGeometry(rs.geometry.clone(), transferSec.num);
            transfers = [[topFloor, topCeiling], [bottomFloor, bottomCeiling]];
        }

        return [[floor, ceil], extras, transfers];
    };

    const build = () => {
        const skyGeometry = skyBuilder.build('sky');
        const translucentGeometry = translucencyBuilder.build('map-translucent');
        const geometry = geoBuilder.build('map');
        return { geometry, skyGeometry, translucentGeometry };
    };

    return { addSector, addLinedef, build };
}

export function buildMapGeometry(textureAtlas: MapTextureAtlas, mapRuntime: MapRuntime, renderSectors: RenderSector[]) {
    // Geometry updates happen on the merged geometry but it's more efficient to merge the geometries
    // once. With this little structure, we keep track of all the pending changes to apply them when
    // the geometry has been created.
    let pendingUpdates: MapUpdater[] = [];
    let mapUpdater: MapGeometryUpdater = (() => {
        return {
            moveFlat: (idx, z) => pendingUpdates.push(m => m.moveFlat(idx, z)),
            applyFlatTexture: (idx, tx) => pendingUpdates.push(m => m.applyFlatTexture(idx, tx)),
            updateWall: (idx, ld, face, tx, w, t, b, ox, oy) => pendingUpdates.push(m => m.updateWall(idx, ld, face, tx, w, t, b, ox, oy)),
            applyLightLevel: (idx, n) => pendingUpdates.push(m => m.applyLightLevel(idx, n)),
            flipWallFace: (idx, n) => pendingUpdates.push(m => m.flipWallFace(idx, n)),
        };
    })();

    const mapBuilder = mapGeometryBuilder(textureAtlas);

    const scheduledLinedefChanges = new Set<LineDef>();

    const linedefUpdaters = new Map<number, MapUpdater>();
    const sectorZChanges = new Map<number, MapUpdater[]>();
    const sectorFlatChanges = new Map<number, MapUpdater[]>();
    const appendUpdater = (map: typeof sectorZChanges, sector: Sector | undefined, updater: MapUpdater) => {
        if (!sector) {
            return;
        }
        const list = map.get(sector.num) ?? [];
        list.push(updater);
        map.set(sector.num, list);
    }

    const cacheTextures = (side: SideDef) => {
        if (!side) return;
        if (side.lower) textureAtlas.wallTexture(side.lower);
        if (side.middle) textureAtlas.wallTexture(side.middle);
        if (side.upper) textureAtlas.wallTexture(side.upper);
    }

    for (const rs of renderSectors) {
        rs.linedefs.forEach(ld => {
            const updater = mapBuilder.addLinedef(ld);
            linedefUpdaters.set(ld.num, updater);

            // don't update the linedef immediately because two-sided lines may be updated multiple times
            const linedefUpdater = ld.left ? () => scheduledLinedefChanges.add(ld) : updater;

            // In general, the necessary textures are cached as part of running the linedef updater however
            // if a two-sided linedef has a left and right texture then it will only use one at startup and later
            // (like, when a platform lowers) it may need the other but it may not be cached. So we explicitly cache
            // textures to make sure we've loaded everything into the atlas
            cacheTextures(ld.right);
            cacheTextures(ld.left);

            appendUpdater(sectorZChanges, rs.sector, linedefUpdater);
            appendUpdater(sectorZChanges, ld.right.sector.transfer?.right.sector, linedefUpdater);
            appendUpdater(sectorZChanges, ld.left?.sector, linedefUpdater);
            appendUpdater(sectorZChanges, ld.left?.sector.transfer?.right.sector, linedefUpdater);
        });
        if (!rs.geometry) {
            // Plutonia MAP29?
            continue;
        }

        let [[floor, ceil], extras, transfers] = mapBuilder.addSector(rs);

        for (let i = 0; i < extras.length; i++) {
            let extra = rs.extraFlats[i];
            let idx = extras[i];
            // add a tiny offset to z to make sure extra flat is rendered above (floor) or below (ceil) the actual
            // flat to avoid z-fighting. We can use a small offset because doom z values are integers except when the
            // platform is moving but we can tolerate a small error for moving platforms.
            let zOffset = extra.ceil ? 0.001 : -0.001;
            appendUpdater(sectorZChanges, extra.zSector, () => mapUpdater.moveFlat(idx, zOffset + (extra.ceil ? extra.zSector.zCeil : extra.zSector.zFloor)));
            appendUpdater(sectorFlatChanges, extra.flatSector, () => mapUpdater.applyFlatTexture(idx, (extra.ceil ? extra.flatSector.ceilFlat : extra.flatSector.floorFlat)));
        }

        if (!transfers) {
            appendUpdater(sectorZChanges, rs.sector, m => {
                m.moveFlat(floor, rs.sector.zFloor);
                m.moveFlat(ceil, rs.sector.skyHeight ?? rs.sector.zCeil);
            });
            appendUpdater(sectorFlatChanges, rs.sector, m => {
                m.applyFlatTexture(ceil, rs.sector.ceilFlat);
                m.applyFlatTexture(floor, rs.sector.floorFlat);
            });
        } else {
            const controlSec = rs.sector.transfer.right.sector;
            const [[topFloor, topCeiling], [bottomFloor, bottomCeiling]] = transfers;
            const changer = (m: MapGeometryUpdater) => {
                // TODO: also set palette? we need to choose colours based on palette first
                // (actually, this should be done in the player logic when the player moves into a sector with transfer then we check for palette change)
                // Set up the B partition using the normal floor/ceiling
                m.moveFlat(ceil, controlSec.skyHeight ?? controlSec.zCeil);
                m.applyFlatTexture(ceil, rs.sector.ceilFlat);
                m.moveFlat(floor, controlSec.zFloor);
                m.applyFlatTexture(floor, rs.sector.floorFlat);

                if (rs.sector.zCeil > controlSec.zCeil) {
                    // position fake ceiling/floor to create A partition
                    m.moveFlat(topCeiling, rs.sector.skyHeight ?? rs.sector.zCeil);
                    m.applyFlatTexture(topCeiling, controlSec.ceilFlat);
                    m.moveFlat(topFloor, controlSec.zCeil);
                    m.applyFlatTexture(topFloor, controlSec.floorFlat);
                } else {
                    // hide A partition and use real ceiling
                    const zCeil = rs.sector.skyHeight ?? rs.sector.zCeil
                    m.moveFlat(topCeiling, zCeil + .1);
                    m.moveFlat(topFloor, zCeil + .1);
                }

                if (rs.sector.zFloor < controlSec.zFloor) {
                    // position fake ceiling/floor to create C partition
                    m.moveFlat(bottomCeiling, controlSec.zFloor);
                    m.applyFlatTexture(bottomCeiling, controlSec.ceilFlat);
                    m.moveFlat(bottomFloor, rs.sector.zFloor);
                    m.applyFlatTexture(bottomFloor, controlSec.floorFlat);
                } else {
                    // hide C partition and use real floor
                    m.moveFlat(bottomCeiling, controlSec.zFloor - .1);
                    m.moveFlat(bottomFloor, controlSec.zFloor - .1);
                }
            };

            appendUpdater(sectorZChanges, rs.sector, changer);
            appendUpdater(sectorZChanges, controlSec, changer);
            appendUpdater(sectorFlatChanges, rs.sector, changer);
            appendUpdater(sectorFlatChanges, controlSec, changer);
        }
    }

    // We subscribe to a property change events so keep track of unsubscribes
    // so we don't leak memory in HMR situation (or when reloading a map)
    let disposables: (() => void)[] = [];

    const updateLinedef = (line: LineDef) => linedefUpdaters.get(line.num)?.(mapUpdater);
    disposables.push(mapRuntime.events.auto('wall-texture', updateLinedef)());

    const updateSectorFlat = (sector: Sector) => sectorFlatChanges.get(sector.num)?.forEach(fn => fn(mapUpdater));
    disposables.push(mapRuntime.events.auto('sector-flat', updateSectorFlat)());

    const updateSectorZ = (sector: Sector) => sectorZChanges.get(sector.num)?.forEach(fn => fn(mapUpdater));
    disposables.push(mapRuntime.events.auto('sector-z', updateSectorZ)());

    const resetMotion = () => {
        geometry.attributes.doomMotion.array.fill(0);
        geometry.attributes.doomMotion.needsUpdate = true;
        skyGeometry.attributes.doomMotion.array.fill(0);
        skyGeometry.attributes.doomMotion.needsUpdate = true;
        translucentGeometry.attributes.doomMotion.array.fill(0);
        translucentGeometry.attributes.doomMotion.needsUpdate = true;
    }
    disposables.push(mapRuntime.events.auto('tick-start', resetMotion)());
    const update2SidedLinedefs = () => {
        scheduledLinedefChanges.forEach(updateLinedef);
        scheduledLinedefChanges.clear();
    }
    disposables.push(mapRuntime.events.auto('tick-end', update2SidedLinedefs)());

    mapRuntime.data.sectors.forEach(sector => {
        updateSectorFlat(sector);
        updateSectorZ(sector);
    });

    const { geometry, skyGeometry, translucentGeometry } = mapBuilder.build();
    mapUpdater = mapGeometryUpdater(textureAtlas);
    // all map geometry is built, so apply the update functions to position and size it
    pendingUpdates.forEach(fn => fn(mapUpdater));
    update2SidedLinedefs();
    // reset motion params after moving sectors because maps always start in a static state
    resetMotion();
    textureAtlas.commit();

    const dispose = () => disposables.forEach(fn => fn());
    return { geometry, skyGeometry, translucentGeometry, dispose };
}

type MapGeometryUpdater = ReturnType<typeof mapGeometryUpdater>;
type MapUpdater = (m: MapGeometryUpdater) => void;
export function mapGeometryUpdater(textures: MapTextureAtlas) {
    // lots of parameters here...
    const updateWall = (info: GeoInfo, ld: LineDef, frontFacing: boolean, textureName: string, width: number, top: number, bottom: number, offsetX: number, offsetY: number) => {
        const height = !textureName ? 0 : Math.max(0, top - bottom);
        bottom = top - height;

        const attr = info.geom.attributes;
        const [index, tx] = textures.wallTexture(textureName);

        // You know... I wonder if we could push even more of this into the fragment shader? We could put xOffset/yOffset
        // and maybe even pegging offset too. The drawback there is that mostly these values don't change (except xOffset/yOffset
        // for animated textures) so maybe it's not the right place?
        const offset2 = info.vertexOffset * 2;
        const invHeight = 1 / tx.height;
        const invWidth = 1 / tx.width;
        attr.uv.array[offset2 + 0] = attr.uv.array[offset2 + 4] = offsetX * invWidth;
        attr.uv.array[offset2 + 1] = attr.uv.array[offset2 + 3] = ((height % tx.height) - height + offsetY) * invHeight;
        attr.uv.array[offset2 + 5] = attr.uv.array[offset2 + 7] = ((height % tx.height) + offsetY) * invHeight;
        attr.uv.array[offset2 + 2] = attr.uv.array[offset2 + 6] = (width + offsetX) * invWidth;
        attr.uv.needsUpdate = true;

        // set texture index and animation offset (if the texture is animated)
        const animateFlag = textures.animationInfo.get(index) ? 1 : 0;
        let end = (info.vertexCount + info.vertexOffset) * 2;
        for (let i = info.vertexOffset * 2; i < end; i += 2) {
            attr.texN.array[i + 0] = index;
            attr.texN.array[i + 1] = animateFlag;
        }
        attr.texN.needsUpdate = true;

        // motion
        const offset3 = info.vertexOffset * 3;
        const topMotion = attr.position.array[offset3 + 2] - top;
        const bottomMotion = attr.position.array[offset3 + 8] - bottom;
        const offsetMotion = info.lastYOffset - offsetY;
        info.lastYOffset = offsetY;
        attr.doomMotion.array[offset3 + 2] = attr.doomMotion.array[offset3 + 5] = topMotion;
        attr.doomMotion.array[offset3 + 8] = attr.doomMotion.array[offset3 + 11] = bottomMotion;
        // motion has to offset texture uv too because wall can be pegged to floor (like upper textures) or ceiling (plain walls)
        attr.doomMotion.array[offset3 + 1] = attr.doomMotion.array[offset3 + 4] = offsetMotion;
        attr.doomMotion.array[offset3 + 7] = attr.doomMotion.array[offset3 + 10] = topMotion - bottomMotion + offsetMotion;
        attr.doomMotion.needsUpdate = true;

        // geometry
        attr.position.array[offset3 + 2] = attr.position.array[offset3 + 5] = top;
        attr.position.array[offset3 + 8] = attr.position.array[offset3 + 11] = bottom;
        attr.position.needsUpdate = true;

        // wall scrolling
        const xScroll = frontFacing ? ld.scrollSpeed.dx : 0;
        const yScroll = frontFacing ? ld.scrollSpeed.dy : 0;
        for (let i = info.vertexOffset * 2, end = (info.vertexOffset + info.vertexCount) * 2; i < end; i += 2) {
            info.geom.attributes.doomOffset.array[i] = xScroll;
            info.geom.attributes.doomOffset.array[i + 1] = yScroll;
        }
        info.geom.attributes.doomOffset.needsUpdate = true;
    };

    const flipWallFace = (info: GeoInfo, sectorNum: number) => {
        const offset = info.vertexOffset * 3;
        const geo = info.geom;

        applyLightLevel(info, sectorNum);

        // rotate wall around the up axis by 180
        let x1 = geo.attributes.position.array[offset + 0];
        let y1 = geo.attributes.position.array[offset + 1];
        geo.attributes.position.array[offset + 0] = geo.attributes.position.array[offset + 9];
        geo.attributes.position.array[offset + 1] = geo.attributes.position.array[offset + 10];
        geo.attributes.position.array[offset + 9] = x1;
        geo.attributes.position.array[offset + 10] = y1;

        let x2 = geo.attributes.position.array[offset + 3];
        let y2 = geo.attributes.position.array[offset + 4];
        geo.attributes.position.array[offset + 3] = geo.attributes.position.array[offset + 6];
        geo.attributes.position.array[offset + 4] = geo.attributes.position.array[offset + 7];
        geo.attributes.position.array[offset + 6] = x2;
        geo.attributes.position.array[offset + 7] = y2;

        geo.attributes.position.needsUpdate = true;

        // flip normals so lighting works
        for (let i = info.vertexOffset * 3, end = (info.vertexOffset + info.vertexCount) * 3; i < end; i++) {
            geo.attributes.normal.array[i] *= -1;
        }
        geo.attributes.normal.needsUpdate = true;
    };

    const applyFlatTexture = (info: GeoInfo, textureName: string) => {
        const geo = info.geom;
        const textureIndex = textures.flatTexture(textureName)[0];
        const animateFlag = textures.animationInfo.get(textureIndex) ? 1 : 0;
        let end = (info.vertexCount + info.vertexOffset) * 2;
        for (let i = info.vertexOffset * 2; i < end; i += 2) {
            geo.attributes.texN.array[i + 0] = textureIndex;
            geo.attributes.texN.array[i + 1] = animateFlag;
        }
        geo.attributes.texN.needsUpdate = true;
    };

    const moveFlat = (info: GeoInfo, zPosition: number) => {
        const geo = info.geom;
        let end = (info.vertexCount + info.vertexOffset) * 3;
        for (let i = info.vertexOffset * 3; i < end; i += 3) {
            geo.attributes.doomMotion.array[i + 2] = geo.attributes.position.array[i + 2] - zPosition;
            geo.attributes.position.array[i + 2] = zPosition;
        }
        geo.attributes.doomMotion.needsUpdate = true;
        geo.attributes.position.needsUpdate = true;
    };

    const applyLightLevel = (info: GeoInfo, sectorNum: number) => {
        info.geom.attributes.doomLight.array.fill(sectorNum, info.vertexOffset, info.vertexOffset + info.vertexCount);
        info.geom.attributes.doomLight.needsUpdate = true;
    }

    return {
        moveFlat,
        applyFlatTexture,
        updateWall,
        applyLightLevel,
        flipWallFace,
    }
}
