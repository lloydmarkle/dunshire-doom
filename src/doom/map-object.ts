import { store, type Store } from "./store";
import { thingSpec } from "./things";
import { StateIndex, MFFlags, type MapObjectInfo, MapObjectIndex, SoundIndex } from "./doom-things-info";
import { Vector3 } from "three";
import { HALF_PI, signedLineDistance, type Vertex, randInt, ticksPerSecond, sweepAABBLine } from "./math";
import { hittableThing, type Sector, type TraceHit, hitSkyFlat, hitSkyWall, type TraceParams, type Block, baseMoveTrace, type BlockRegion, zeroVec, type LineDef } from "./map-data";
import { type GameTime } from "./game";
import { mobjStateMachine } from "./sprite";
import type { MapRuntime } from "./map-runtime";
import type { PlayerWeapon, ThingSpec, InventoryWeapon } from "./things";
import { exitLevel } from "./specials";
import { MoveDirection } from "./things/monsters";

export const angleBetween = (mobj1: MapObject, mobj2: MapObject) =>
    Math.atan2(
        mobj2.position.y - mobj1.position.y,
        mobj2.position.x - mobj1.position.x);

const _distVec = new Vector3();
export const xyDistanceBetween = (mobj1: MapObject, mobj2: MapObject) => {
    _distVec.copy(mobj2.position).sub(mobj1.position);
    return Math.sqrt(_distVec.x * _distVec.x + _distVec.y * _distVec.y);
}

type Mover = (mobj: MapObject, move: Vector3) => void;
const bodyMover: Mover = (() => {
    const vec = new Vector3();
    const slideMove = (vel: Vector3, x: number, y: number) => {
        // slide along wall instead of moving through it
        vec.set(x, y, 0);
        // we are only interested in cancelling xy movement so preserve z
        const z = vel.z;
        vel.projectOnVector(vec);
        vel.z = z;
    };

    let self: MapObject;
    let start = new Vector3();
    let move: Vector3;
    let blocker: TraceHit = 1 as any;
    let blockFlags = 0;
    const traceParams: TraceParams = {
        objectHitLimit: 20,
        // these will be filled in before calling .traceMove()
        ...baseMoveTrace,
        start,
        hitObject: hit => {
            const canPickup = hit.mobj.info.flags & MFFlags.MF_SPECIAL;
            // kind of like PIT_CheckThing
            const ignoreHit = (false
                || (hit.mobj === self) // don't collide with yourself
                || (!(hit.mobj.info.flags & hittableThing)) // not hittable
                || (hit.mobj.hitC === hitCount) // already hit this mobj
                || ((canPickup || self.map.game.settings.moveChecksZ.val) && (
                    (start.z + self.info.height < hit.mobj.position.z) || // passed under target
                    (start.z > hit.mobj.position.z + hit.mobj.info.height) // passed over target
                ))
            );
            if (ignoreHit) {
                return true;
            }
            hit.mobj.hitC = hitCount;

            if (canPickup) {
                self.pickup(hit.mobj);
                return true;
            }
            blocker = hit;
            if (hit.axis === 'y') {
                slideMove(move, 1, 0);
            } else {
                slideMove(move, 0, 1);
            }
            return !blocker;
        },
        hitLine: hit => {
            const twoSided = Boolean(hit.line.left);
            const blocking = Boolean(hit.line.flags & blockFlags);
            if (twoSided && !blocking) {
                const back = hit.side <= 0 ? hit.line.left.sector : hit.line.right.sector;

                const floorChangeOk = (back.zFloor - start.z <= maxStepSize);
                const transitionGapOk = (back.zCeil - start.z >= self.info.height);
                const newCeilingFloorGapOk = (back.zCeil - back.zFloor >= self.info.height);
                const dropOffOk =
                    (self.info.flags & (MFFlags.MF_DROPOFF | MFFlags.MF_FLOAT)) ||
                    (start.z - back.zFloor <= maxStepSize);

                if (newCeilingFloorGapOk && transitionGapOk && floorChangeOk && dropOffOk) {
                    if (hit.line.special) {
                        const startSide = Math.sign(signedLineDistance(hit.line, start));
                        const endSide = Math.sign(signedLineDistance(hit.line, vec));
                        if (startSide !== endSide) {
                            self.map.triggerSpecial(hit.line, self, 'W', hit.side);
                            // a teleport could changes mobj position so only continue is position is unchanged
                            return start.equals(self.position);
                        }
                    }
                    return true; // step/ceiling/drop-off collision is okay so try next line
                }
            }
            if (self.spawnSkipLines.has(hit.line)) {
                return true;
            }

            if (hit.line.hitC === hitCount) {
                // we've already hit this wall? stop moving because we're in a concave corner (e1m1 imp platform or e1m3 near blue key door)
                move.set(0, 0, 0);
                return true;
            }
            hit.line.hitC = hitCount;

            blocker = hit;
            slideMove(move, hit.line.dx, hit.line.dy);
            return !blocker;
        },
        hitFlat: hit => {
            // hit a floor or ceiling
            self.hitFlat(hit.point.z);
            if (self.info.flags & MFFlags.MF_SKULLFLY) {
                blocker = hit;
            } else if (hit.sector.zCeil - hit.sector.zFloor < self.info.height) {
                // stop move if we're being crushed
                move.set(0, 0, 0);
                return false;
            }
            return !blocker;
        }
    };

    return (mobj, moveVec) => {
        if (mobj.info.flags & MFFlags.MF_NOCLIP) {
            mobj.position.add(moveVec);
            mobj.positionChanged();
            return;
        }

        self = mobj;
        traceParams.start.copy(self.position);
        traceParams.move = move = moveVec;
        traceParams.radius = mobj.info.radius;
        traceParams.height = mobj.info.height;
        blockFlags = self.isMonster ? 0x0003 : 0x0001;

        blocker = 1 as any;
        hitCount += 1;
        while (blocker) {
            blocker = null;
            vec.copy(start).add(move);
            mobj.map.data.traceMove(traceParams);

            if (blocker && mobj.info.flags & MFFlags.MF_SKULLFLY) {
                // skull hit something so stop flying
                mobj.info.flags &= ~MFFlags.MF_SKULLFLY;
                mobj.setState(mobj.info.spawnstate);
                // if hit is a mobj, then damage it
                if ('mobj' in blocker) {
                    const damage = mobj.info.damage * self.rng.int(1, 8);
                    blocker.mobj.damage(damage, mobj, mobj);
                    move.set(0, 0, 0);
                }
            }
        }
        mobj.position.add(move);
        mobj.positionChanged();
    };
})();

export const missileMover: Mover = (() => {
    const explode = (mobj: MapObject) => {
        // self.info.flags &= ~MFFlags.MF_MISSILE;
        mobj.velocity.set(0, 0, 0);
        mobj.setState(mobj.info.deathstate, -mobj.rng.int(0, 2));
        mobj.map.game.playSound(mobj.info.deathsound, mobj);
    };

    let self: MapObject;
    let start: Vector3;
    const traceParams: TraceParams = {
        ...baseMoveTrace,
        hitObject: hit => {
            // kind of like PIT_CheckThing
            const ignoreHit = (false
                || (hit.mobj === self) // don't collide with yourself
                || (self.chaseTarget === hit.mobj) // don't hit shooter
                || !(hit.mobj.info.flags & hittableThing) // not hittable
                || (start.z + self.info.height < hit.mobj.position.z) // passed under target
                || (start.z > hit.mobj.position.z + hit.mobj.info.height) // passed over target
            );
            if (ignoreHit) {
                return true;
            }

            if (!(hit.mobj.info.flags & MFFlags.MF_SHOOTABLE)) {
                return Boolean(hit.mobj.info.flags & MFFlags.MF_SOLID);
            }
            // same species does not damage hit.mobj but still explodes missile
            // this is quite clever because bullets shooters (chaingun guys, shotgun guys, etc.) don't shoot
            // missiles and therefore will still attack each other
            const sameSpecies = self.chaseTarget && (
                self.chaseTarget.type === hit.mobj.type ||
                (self.chaseTarget.type === MapObjectIndex.MT_KNIGHT && hit.mobj.type === MapObjectIndex.MT_BRUISER)||
                (self.chaseTarget.type === MapObjectIndex.MT_BRUISER && hit.mobj.type === MapObjectIndex.MT_KNIGHT)
            );
            if (!sameSpecies) {
                const damage = self.info.damage * self.rng.int(1, 8);
                hit.mobj.damage(damage, self, self.chaseTarget);
            }
            explode(self);
            return false;
        },
        hitLine: hit => {
            const twoSided = Boolean(hit.line.left);
            let exploded = false;
            if (twoSided) {
                const front = (hit.side === -1 ? hit.line.right : hit.line.left).sector;
                const back = (hit.side === -1 ? hit.line.left : hit.line.right).sector;
                if (hitSkyWall(start.z, front, back)) {
                    self.map.destroy(self);
                    return false;
                }

                exploded = exploded || (start.z < back.zFloor);
                exploded = exploded || (start.z + self.info.height > back.zCeil);
            }

            if (!twoSided || exploded) {
                if (hit.line.special) {
                    self.map.triggerSpecial(hit.line, self, 'G', hit.side);
                }
                explode(self);
                return false;
            }
            return true;
        },
        hitFlat: hit => {
            if (hitSkyFlat(hit)) {
                self.map.destroy(self);
            } else {
                explode(self);
            }
            return false;
        }
    };

    return (mobj, move) => {
        self = mobj;
        traceParams.start = start = mobj.position;
        traceParams.move = move;
        traceParams.radius = mobj.info.radius;
        traceParams.height = mobj.info.height;
        mobj.map.data.traceMove(traceParams);

        mobj.position.add(move);
        mobj.positionChanged();
    };
})();

const updateBlockMapPosition = (() => {
    let scanN = 1;

    const touchSectors = (mo: MapObject, radius: number, block: Block) => {
        for (let i = 0, n = block.segs.length; i < n; i++) {
            const seg = block.segs[i];
            if (!seg.linedef.left || seg.blockHit === scanN) {
                continue;
            }
            const hit = sweepAABBLine(mo.position, radius, zeroVec, seg);
            if (hit) {
                seg.blockHit = scanN;
                mo.sectorMap.set(seg.linedef.left.sector, scanN);
                mo.sectorMap.set(seg.linedef.right.sector, scanN);
            }
        }
    }

    const updateBlockmap = (mo: MapObject) => {
        const blockMap = mo.map.data.blockMap;
        // Use a slightly smaller radius for monsters (see reasoning as note in monsters.ts findMoveBlocker())
        // TODO: I'd like to find a more elegant solution to this but nothing is coming to mind
        const radius = mo.isMonster ? mo.info.radius - 1 : mo.info.radius;

        const rOld = mo.blockArea;
        const rNew = blockMap.blockRegion(
            mo.position.x - radius, mo.position.y - radius,
            mo.position.x + radius, mo.position.y + radius,
        );

        // I wrote this is a much more complex way to figure out the diff of rOld and rNew and only
        // add/delete from block.mobjs on changes but it turns out it wasn't much more efficient so
        // we just go with this for now. I also tried just inlining the regionTrace loop here to avoid
        // a callback but it didn't seem to make a difference. JS runtimes are so fast.
        blockMap.regionTracer(rOld, block => block.mobjs.delete(mo));
        blockMap.regionTracer(rNew, block => {
            touchSectors(mo, radius, block);
            block.mobjs.add(mo);
        });

        // update block area
        rOld[0] = rNew[0];
        rOld[1] = rNew[1];
        rOld[2] = rNew[2];
        rOld[3] = rNew[3];
    }

    return (mo: MapObject) => {
        const map = mo.map;

        // figure out the sector were the mobj center is
        const sector = map.data.findSector(mo.position.x, mo.position.y);
        if (mo.info.flags & MFFlags.MF_NOBLOCKMAP) {
            return sector;
        }

        scanN += 1;
        mo.sectorMap.set(sector, scanN);
        updateBlockmap(mo);
        mo.sectorMap.forEach((rev, sector) => {
            if (scanN !== rev) {
                map.sectorObjs.get(sector).delete(mo);
                mo.sectorMap.delete(sector);
            } else {
                map.sectorObjs.get(sector).add(mo);
            }
        });
        return sector;
    };
})();

export const isMonster = (spec: ThingSpec) =>
    spec.moType !== MapObjectIndex.MT_PLAYER &&
    (spec.class === 'M' || Boolean(spec.mo.flags & (MFFlags.MF_COUNTKILL | MFFlags.MF_SHOOTABLE | MFFlags.MF_SOLID)))

export const maxFloatSpeed = 4;
export const maxStepSize = 24;
export const stopVelocity = 0.0001;
const friction = .90625;
let hitCount = 0;
export class MapObject {
    private static objectCounter = 0;
    readonly id = MapObject.objectCounter++;

    // collision detection stuff
    // check for already hit lines/mobjs
    hitC: number;
    blockHit = 0;
    blockArea: BlockRegion = [-1, -1, -1, -1];
    sectorMap = new Map<Sector, number>();
    private readonly mover: Mover;
    spawnSkipLines = new Set<LineDef>();

    protected _zFloor = -Infinity;
    protected _zCeil = Infinity;
    get zCeil() { return this._zCeil; }
    get zFloor() { return this._zFloor; }
    get rng() { return this.map.game.rng; }

    protected _attacker: MapObject;
    get attacker() { return this._attacker; }

    // ai stuff
    movedir = MoveDirection.None;
    movecount = 0;
    reactiontime = 0;
    chaseThreshold = 0;
    chaseTarget: MapObject;
    tracerTarget: MapObject;
    lastPlayerCheck = 0;
    stateIndex = StateIndex.S_NULL;
    stateTics = 0;
    get states() { return this.map.game.wad.gameDefinitions.states }

    readonly canSectorChange: (sector: Sector, zFloor: number, zCeil: number) => boolean;
    readonly sectorChanged: (sector: Sector) => void;
    readonly positionChanged: () => void;
    readonly applyPositionChanged: () => void;

    private _sector: Sector;
    get sector(): Sector { return this._sector; };

    readonly info: MapObjectInfo;
    health = 0;
    readonly position = new Vector3();
    readonly velocity = new Vector3();
    readonly renderShadow = store(false);
    // misc data set and used by the renderer
    readonly renderData = {};

    teleported = false;
    get isDead() { return this.health <= 0; }
    protected _positionChanged = false;
    protected _isMoving = false;
    protected _onGround = true;
    get onGround() { return this.position.z <= this._zFloor; }
    readonly isMonster: boolean;
    readonly type: MapObjectIndex;
    get description() { return this.spec.description; }
    get class() { return this.spec.class; }
    get onPickup() { return this.spec.onPickup; }
    readonly originalRadius: number;

    constructor(readonly map: MapRuntime, protected spec: ThingSpec, pos: Vertex, public direction: number) {
        // create a copy because we modify stuff (especially flags but also radius, height, maybe mass?)
        this.info = { ...spec.mo };
        this.originalRadius = spec.mo.radius;
        this.type = spec.moType;
        this.isMonster = isMonster(spec);
        this.health = this.info.spawnhealth;
        this.reactiontime = map.game.skill === 5 ? 0 : this.info.reactiontime;

        if (this.info.flags & MFFlags.MF_SHADOW) {
            this.renderShadow.set(true);
        }

        // only players, monsters, and dropped things are moveable
        const moveable = this.isMonster || (this.info.flags & MFFlags.MF_DROPPED) || spec.moType === MapObjectIndex.MT_PLAYER;
        this.mover = (this.info.flags & MFFlags.MF_MISSILE) ? missileMover : bodyMover;
        const nonMoverZFloor = (sector: Sector, zFloor: number) => (this.sector ?? sector).zFloor;
        const highestFittingZFloor = !moveable ? nonMoverZFloor
            : (sector: Sector, zFloor: number, zCeil: number) => {
                this.sectorMap.forEach((n, sec) => {
                    const floor = (sector === sec) ? zFloor : sec.zFloor;
                    const step = floor - this.position.z;
                    // only allow step if it's small and we can fit in the ceiling/floor gap
                    // (see imp near sector 75 in E1M7)
                    if (step >= 0 && step <= maxStepSize && zCeil - floor >= this.info.height) {
                        zFloor = Math.max(floor, zFloor);
                    }
                });
                return zFloor;
            };
        const highestZFloor = !moveable ? nonMoverZFloor
            : (sector: Sector, zFloor: number) => {
                this.sectorMap.forEach((n, sec) =>
                    zFloor = (sector === sec) ? zFloor : Math.max(sec.zFloor, zFloor));
                return zFloor;
            };

        const lowestZCeil = !moveable
            ? (sector: Sector, zCeil: number) => (this.sector ?? sector).zCeil
            : (sector: Sector, zCeil: number) => {
                this.sectorMap.forEach((n, sec) =>
                    zCeil = (sector === sec) ? zCeil : Math.min(sec.zCeil, zCeil));
                return zCeil;
            };

        this.canSectorChange = (sector, zFloor, zCeil) => {
            const floor = highestZFloor(sector, zFloor);
            const ceil = lowestZCeil(sector, zCeil);
            return ((ceil - floor) >= this.info.height);
        };

        const fromCeiling = (this.info.flags & MFFlags.MF_SPAWNCEILING);
        this.sectorChanged = sector => {
            // check that we are on the ground before updating zFloor because if we were on the ground before
            // change, we want to force object to the ground after the change
            const onGround = this.position.z <= this._zFloor;
            this._zCeil = lowestZCeil(sector, sector.zCeil);
            this._zFloor = highestZFloor(sector, sector.zFloor);
            // ceiling things or things on the ground always update
            if (fromCeiling || onGround) {
                this.position.z = fromCeiling ? (this.zCeil - this.info.height) : this.zFloor;
                this.positionChanged();
            }
        };

        this.positionChanged = () => {
            this._positionChanged = true;
            this._onGround = this.position.z <= this._zFloor;
        }
        this.applyPositionChanged = () => {
            this._positionChanged = false;
            const sector = updateBlockMapPosition(this);
            this._zCeil = lowestZCeil(sector, sector.zCeil);
            const lastZFloor = this._zFloor;
            // we want the sector with the highest floor which means we float a little when standing on an edge
            this._zFloor = highestFittingZFloor(sector, sector.zFloor, this._zCeil);
            if (!this._sector) {
                // first time setting sector so set zpos based on sector containing the object center
                this.position.z = fromCeiling ? (this.zCeil - this.info.height) : sector.zFloor
            }
            this._onGround = this.position.z <= this._zFloor;
            this._sector = sector;
            if (lastZFloor !== this._zFloor) {
                this.applyGravity();
            }
            this.spawnSkipLines.forEach(ld => {
                const hit = sweepAABBLine(this.position, this.info.radius, zeroVec, ld);
                if (!hit) {
                    this.spawnSkipLines.delete(ld);
                }
            });
            map.events.emit('mobj-updated-position', this);
        };
        this.teleport(pos.x, pos.y, 0);
    }

    initializeStateMachine() {
        // set state last because it may trigger other actions (like find player or play a sound)
        mobjStateMachine.set(this, this.info.spawnstate);
        // initial spawn sets ticks a little randomly so animations don't all move at the same time
        if (this.stateTics > 0) {
            this.stateTics = this.map.game.rng.int(1, this.stateTics);
        }
    }

    dispose() {
        this.sectorMap.forEach((rev, sec) => this.map.sectorObjs.get(sec).delete(this));
        this.map.data.blockMap.regionTracer(this.blockArea, block => block.mobjs.delete(this));
        // don't update position after object destroyed
        (this as any).applyPositionChanged = () => {};
    }

    get spriteTime() { return 1 / this.states[this.stateIndex].tics; }
    get spriteCompletion() { return 1 - this.stateTics * this.spriteTime; }

    tick() {
        this.teleported = false;
        this._isMoving = this.velocity.lengthSq() > stopVelocity;
        this._onGround = this.position.z <= this._zFloor;

        this.applyFriction();
        this.updatePosition();
        this.applyGravity();

        mobjStateMachine.tick(this);
        // TODO: update movecount (+other nightmare-only handling)

        if (this._positionChanged) {
            this.applyPositionChanged();
        }
    }

    protected applyFriction() {
        if (this._onGround && this._isMoving && !(this.info.flags & (MFFlags.MF_MISSILE | MFFlags.MF_SKULLFLY))) {
            // friction (not z because gravity)
            this.velocity.x *= friction;
            this.velocity.y *= friction;
        }
    }

    resurrect() {
        this.velocity.set(0, 0, 0);
        this.setState(this.spec.mo.raisestate)
        this.health = this.spec.mo.spawnhealth;
        this.info.flags = this.spec.mo.flags;
        if (this.map.game.settings.ghostMonsters.val) {
            this.info.height *= 4;
        } else {
            this.info.height = this.spec.mo.height;
            this.info.radius = this.spec.mo.radius;
        }
        if (this.info.flags & MFFlags.MF_COUNTKILL) {
            this.map.stats.aliveMonsters += 1;
        }
    }

    // kind of like P_DamageMobj
    // inflictor is the thing doing damage (thing or missile) or null for slime/crushing
    // source is the thing that shot the missile (or null)
    damage(amount: number, inflictor?: MapObject, source?: MapObject) {
        // make sure we are dealing integer damage
        amount = Math.round(amount);
        this._attacker = source;

        if (!(this.info.flags & MFFlags.MF_SHOOTABLE)) {
            // this occurs when a lost soul slams into an obstacle
            return;
        }
        if (this.info.flags & MFFlags.MF_SKULLFLY) {
            this.velocity.set(0, 0, 0);
        }

        this.damageThrust(amount, inflictor, source);
        this.health -= amount;
        if (this.health <= 0) {
            this.kill(source);
            return;
        }

        this.reactiontime = 0;
        if (this.rng.real() < this.info.painchance && !(this.info.flags & MFFlags.MF_SKULLFLY)) {
            this.info.flags |= MFFlags.MF_JUSTHIT;
            this.setState(this.info.painstate);
        }

        const setChaseTarget =
            this.map.game.wad.gameDefinitions.misc.monstersInfight &&
            (!this.chaseThreshold || this.type === MapObjectIndex.MT_VILE)
            && source && this !== source && source.type !== MapObjectIndex.MT_VILE
        if (setChaseTarget) {
            this.chaseTarget = source;
            this.chaseThreshold = 100;
            if (this.stateIndex === this.info.spawnstate && this.info.seestate !== StateIndex.S_NULL) {
                this.setState(this.info.seestate);
            }
        }
    }

    protected damageThrust(amount: number, inflictor?: MapObject, source?: MapObject) {
        const shouldApplyThrust = (inflictor
            && !(this.info.flags & MFFlags.MF_NOCLIP)
            && !(source instanceof PlayerMapObject && source.weapon.val.name === 'chainsaw'));
        if (shouldApplyThrust) {
            let angle = angleBetween(inflictor, this);
            // 12.5 is (100 * (1 << 16 >> 3)) / (1<<16) (see P_DamageMobj)
            let thrust = amount * 12.5 / this.info.mass;
            // as a nifty effect, fall forwards sometimes on kill shots (when player is below thing they are shooting at)
            const shouldFallForward = (amount < 40
                && amount > this.health
                && this.position.z - inflictor.position.z > 64
                && (this.rng.real() < .5));
            if (shouldFallForward) {
                angle += Math.PI;
                thrust *= 4;
            }
            this.thrust(thrust * Math.cos(angle), thrust * Math.sin(angle), 0);
        }
    }

    thrust(x: number, y: number, z: number) {
        this.velocity.x += x;
        this.velocity.y += y;
        this.velocity.z += z;
    }

    teleport(x: number, y: number, z: number) {
        this.teleported = true;
        this.position.set(x, y, z);
        this.applyPositionChanged();

        // DOOM's collision detection happened in discrete steps so it was sometimes okay for objects to spawn or teleport
        // onto blocking lines so long as the next move moved them off it. Our continuous system doesn't handle this well
        // so instead we keep a list of blocking walls we spawn on top of and skip them. Kind of hack.
        const blockFlags = this.isMonster ? 0x0003 : 0x0001;
        this.map.data.blockMap.regionTracer(this.blockArea, block => {
            for (let i = 0, n = block.segs.length; i < n; i++) {
                const seg = block.segs[i];
                const blocking = seg.linedef.left && Boolean(seg.linedef.flags & blockFlags);
                if (!blocking || this.spawnSkipLines.has(seg.linedef)) {
                    continue;
                }
                const hit = sweepAABBLine(this.position, this.info.radius, zeroVec, seg);
                if (hit) {
                    this.spawnSkipLines.add(seg.linedef);
                }
            }
        });
    }

    kill(source?: MapObject) {
        this.movedir = MoveDirection.None;
        this.info.flags |= MFFlags.MF_CORPSE | MFFlags.MF_DROPOFF;
        this.info.flags &= ~(MFFlags.MF_SHOOTABLE | MFFlags.MF_FLOAT | MFFlags.MF_SKULLFLY);
        if (this.type !== MapObjectIndex.MT_SKULL) {
            this.info.flags &= ~MFFlags.MF_NOGRAVITY;
        }

        if (this.info.flags & MFFlags.MF_COUNTKILL) {
            this.map.stats.aliveMonsters -= 1;

            const player =
                source instanceof PlayerMapObject ? source :
                this.map.game.mode === 'solo' ? this.map.player : null;
            if (player) {
                player.stats.kills += 1;
            }
            // TODO: netgames need to do more (like count frags)
        }

        this.info.height *= .25;
        if (this.health < -this.info.spawnhealth && this.info.xdeathstate !== StateIndex.S_NULL) {
            this.setState(this.info.xdeathstate, -this.rng.int(0, 2));
        } else {
            this.setState(this.info.deathstate, -this.rng.int(0, 2));
        }

        // Some enemies drop things (guns or ammo) when they die
        let dropType =
            (this.type === MapObjectIndex.MT_WOLFSS || this.type === MapObjectIndex.MT_POSSESSED) ? MapObjectIndex.MT_CLIP :
            (this.type === MapObjectIndex.MT_SHOTGUY) ? MapObjectIndex.MT_SHOTGUN :
            (this.type === MapObjectIndex.MT_CHAINGUY) ? MapObjectIndex.MT_CHAINGUN :
            null;
        if (dropType) {
            const mobj = this.map.spawn(dropType, this.position.x, this.position.y);
            mobj.info.flags |= MFFlags.MF_DROPPED; // special versions of items

            // items pop up when dropped (gzdoom has this effect and I think it's pretty cool)
            // don't use pRandom() because it would affect demo playback (if we every implement that...)
            mobj.velocity.z = randInt(5, 7);
            // position slightly above the current floor otherwise it will immediately stick to floor
            mobj.position.z += 1;
        }
    }

    setState(stateIndex: number, tickOffset: number = 0) {
        mobjStateMachine.set(this, stateIndex, tickOffset);
    }

    pickup(mobj: MapObject) {
        // this is only implemented by PlayerMapObject (for now)
        if (this.type === MapObjectIndex.MT_PLAYER) {
            this.map.player.pickup(mobj);
        }
    }

    // kind of P_ZMovement
    protected applyGravity() {
        if (this.info.flags & MFFlags.MF_MISSILE) {
            return;
        }

        if (this.info.flags & MFFlags.MF_FLOAT && this.chaseTarget) {
            if (!(this.info.flags & (MFFlags.MF_SKULLFLY | MFFlags.MF_INFLOAT))) {
                const dist = xyDistanceBetween(this, this.chaseTarget);
                const zDelta = 3 * ((this.chaseTarget.position.z + this.chaseTarget.info.height * .5) - this.position.z);
                if (zDelta < 0 && dist < -zDelta) {
                    this.velocity.z = Math.max(-maxFloatSpeed, this.velocity.z - maxFloatSpeed * this.map.game.time.delta);
                } else if (zDelta > 0 && dist < zDelta) {
                    this.velocity.z = Math.min(maxFloatSpeed, this.velocity.z + maxFloatSpeed * this.map.game.time.delta);
                } else {
                    this.velocity.z *= friction;
                }
            }
        }

        if (this._onGround) {
            this.velocity.z = 0;
            this.position.z = this._zFloor;
        } else {
            if (this.info.flags & MFFlags.MF_NOGRAVITY) {
                return;
            }
            this.velocity.z -= 1;
        }
    }

    // kind of P_XYMovement
    protected updatePosition() {
        // if the monster has no velocity, skip movement check.
        // We still do this for players though so that voodoo dolls pick up items
        if (!this._isMoving && (!this._positionChanged || this.isMonster)) {
            return;
        }
        this.mover(this, this.velocity);
    }

    hitFlat(zVal: number) {
        this.velocity.z = 0;
        this.position.z = zVal;
    }
}

const tickingItems: (Exclude<keyof PlayerInventory['items'], 'computerMap' | 'berserk'>)[] =
    ['berserkTicks', 'invincibilityTicks', 'invisibilityTicks', 'nightVisionTicks', 'radiationSuitTicks'];

// interestingly, sector type 4 and 16 CAN hurt even with radiation suit
const superSlimePainChance = 5 / 255;
const bobTime = ticksPerSecond / 20;
const playerMaxBob = 16;
const playerViewHeightDefault = 41;
const playerViewHeightDefaultHalf = playerViewHeightDefault * .5;
export class PlayerMapObject extends MapObject {
    private viewHeightOffset = playerViewHeightDefault;
    private deltaViewHeight = 0;
    readonly viewHeight = store(this.viewHeightOffset);
    readonly viewHeightNoBob = store(this.viewHeightOffset);

    // for interpolation. It feels like a hack though.
    deltaSectorZFloor = 0;

    // head looking up/down
    pitch = 0;
    // Hmmm... also add roll for fun? or VR? or something?

    bob = 0;
    damageCount = store(0); // mostly for screen fading
    bonusCount = store(0); // mostly for screen fading
    attacking = false;
    refire = false;
    readonly stats = {
        kills: 0,
        items: 0,
        secrets: 0,
    };
    readonly extraLight = store(0);
    readonly weapon = store<PlayerWeapon>(null);
    nextWeapon: InventoryWeapon = null;
    hudMessage = store('');

    private pendingMusicChange: [string, number] = null;

    constructor(readonly inventory: Store<PlayerInventory>, mobj: MapObject) {
        super(mobj.map, thingSpec(mobj.map.game.wad, MapObjectIndex.MT_PLAYER), mobj.position, mobj.direction);

        const base = this.sectorChanged;
        (this as any).sectorChanged = (sec: Sector) => {
            const zf = this._zFloor;
            base(sec);
            if (!(this.info.flags & MFFlags.MF_NOGRAVITY)) {
                this.deltaSectorZFloor += this._zFloor - zf;
            }
        }

        this.renderShadow.subscribe(shadow => {
            if (shadow) {
                this.info.flags |= MFFlags.MF_SHADOW;
            } else {
                this.info.flags &= ~MFFlags.MF_SHADOW;
            }
        });

        this.inventory.subscribe(inv => {
            const invisibleTime = inv.items.invisibilityTicks / ticksPerSecond;
            this.renderShadow.set(invisibleTime > 0);

            const nightVisionTime = inv.items.nightVisionTicks / ticksPerSecond;
            const invunlTime = inv.items.invincibilityTicks / ticksPerSecond;
            const lightOverride =
                invunlTime > 1.0 ? 255 :
                invunlTime > 0.0 ? 0 :
                // first 2 seconds we go from 0->255 then stay at 255 until last 5 seconds where we pulse a few times from 0 to 255
                nightVisionTime ? (
                    nightVisionTime > 60 ? 255 :
                    nightVisionTime > 58 ? 255 * Math.sin(HALF_PI * Math.max(0, (60 - nightVisionTime) / 2)) :
                    nightVisionTime > 4.5 ? 255 :
                    255 * (Math.sin(Math.PI * 2 * nightVisionTime - HALF_PI) * .5 + .5)
                ) :
                this.extraLight.val;
            this.extraLight.set(lightOverride);
        });
    }

    tick() {
        this._positionChanged = false;
        super.tick();

        this.reactiontime = Math.max(0, this.reactiontime - 1);
        this.damageCount.update(val => Math.max(0, val - 1));
        this.bonusCount.update(val => Math.max(0, val - 1));
        this.weapon.val.tick();
        if (this.isDead) {
            super.updatePosition();
            if (this.attacker && this.attacker !== this) {
                this.direction = angleBetween(this, this.attacker);
            }
            if (this._positionChanged) {
                this.applyPositionChanged();
                this._positionChanged = false;
            }
            return;
        }

        this.inventory.update(inv => {
            for (const name of tickingItems) {
                if (inv.items[name]) {
                    inv.items[name] = Math.max(0, inv.items[name] - 1);
                }
            }
            return inv;
        });

        // check special sectors
        const sector = this.sector;
        // different from this.onGround because that depends on this.zFloor which takes into account surrounding sector
        // here we are only looking at the sector containing the player center
        const onGround = this.position.z <= sector.zFloor;
        // Music changes
        if (this.pendingMusicChange) {
            this.pendingMusicChange[1] -= 1;
            if (!this.pendingMusicChange[1]) {
                this.map.musicTrack.set(this.pendingMusicChange[0]);
                this.pendingMusicChange = null;
            }
        }
        if (onGround && !this.pendingMusicChange) {
            const musicChange = this.map.musicChangeSectors.find(e => e.sector === sector);
            if (musicChange) {
                this.pendingMusicChange = [musicChange.track, 30];
            }
        }

        // sector specials (damaging floor, secrets, etc.)
        if (sector.type && onGround) {
            const haveRadiationSuit = this.inventory.val.items.radiationSuitTicks > 0;
            // only cause pain every 31st tick or about .89s
            const isPainTick = (this.map.game.time.tickN.val & 0x1f) === 0;
            const causePain = !haveRadiationSuit && isPainTick;
            // TODO: Boom has some additional pain/secret bits https://doomwiki.org/wiki/Sector#Boom
            if (sector.type === 9) {
                this.stats.secrets += 1;
                sector.type = 0;
            } else if (sector.type === 5 && causePain) {
                this.damage(10);
            } else if (sector.type === 7 && causePain) {
                this.damage(5);
            } else if (sector.type === 16 || sector.type === 4) {
                if ((!haveRadiationSuit || this.rng.real() < superSlimePainChance) && isPainTick) {
                    this.damage(20);
                }
            } else if (sector.type === 11) {
                // disable invincibility to force player to be killed
                this.info.flags &= ~MFFlags.NO_DAMAGE;
                if (causePain) {
                    this.damage(20);
                }
                if (this.health < 11) {
                    exitLevel(this, 'normal');
                }
            }
        }

        const vel = this.velocity.length();
        if (this.stateIndex === StateIndex.S_PLAY && vel > .5) {
            this.setState(StateIndex.S_PLAY_RUN1);
        } else if (this.stateIndex === StateIndex.S_PLAY_RUN1 && vel < .2) {
            this.setState(StateIndex.S_PLAY);
        }
    }

    damage(amount: number, inflictor?: MapObject, source?: MapObject) {
        if (this.map.game.skill === 1) {
            amount *= .5; // half damage in easy skill
        }
        this.damageThrust(amount, inflictor, source);

        let inv = this.inventory.val;
        if (inv.items.invincibilityTicks || (this.info.flags & MFFlags.NO_DAMAGE)) {
            // TODO: doom does damage to invincible players if damage is above 1000 but... why?
            return;
        }

        if (inv.armor) {
            let saved = amount / (inv.armorType == 1 ? 3 : 2);
            if (inv.armor <= saved) {
                // armor is used up
                saved = inv.armor;
                inv.armorType = 0;
            }

            inv.armor -= saved;
            this.inventory.set(inv);
            amount -= saved;
        }

        // end of game hell hack
        if (this.sector.type == 11 && amount >= this.health) {
            amount = this.health - 1;
        }
        this.damageCount.update(val => Math.min(val + amount, 100));

        // NOTE: inflictor is null to avoid damageThrust (it's already applied above)
        super.damage(amount, null, source);
        // TODO: haptic feedback for controllers?
    }

    kill(source?: MapObject) {
        super.kill(source);
        this.weapon.val.deactivate();
        // TODO: some map stats
    }

    xyMove(): void {
        super.updatePosition();
        // always send a position changed event so that the UI updates rotation too. (see the /Camera/*.svelte listening to position changed)
        // We could add a "direction-changed" event but monsters update direction when they change sprite so we don't need it.
        this.applyPositionChanged();
    }

    protected updatePosition(): void {
        // do nothing, super.updatePosition() can be called from game input handling (xyMove) or when we are dead (tick)
    }

    protected applyGravity(): void {
        if (this.isDead) {
            return super.applyGravity();
        }
        if ((this.info.flags & MFFlags.MF_NOCLIP) && (this.info.flags & MFFlags.MF_NOGRAVITY)) {
            return;
        }
        if (this._onGround && this.velocity.z <= stopVelocity) {
            this.hitFlat(this.zFloor);
        }
    }

    hitFlat(zVal: number): void {
        // smooth step up
        if (this.position.z < zVal) {
            this.viewHeightOffset -= zVal - this.position.z;
            // this means we change view height by 1, 2, or 3 depending on the step
            this.deltaViewHeight = (playerViewHeightDefault - this.viewHeightOffset) * .125;
        }
        // hit the ground so lower the screen
        if (this.position.z > zVal) {
            this.deltaViewHeight = this.velocity.z * .125;
            // if we hit the ground hard, play a sound
            if (this.velocity.z < -8) {
                this.map.game.playSound(SoundIndex.sfx_oof, this);
            }
        }
        super.hitFlat(zVal);
    }

    // P_CalcHeight in p_user.c
    updateViewHeight(time: GameTime) {
        if (this.info.flags & MFFlags.MF_NOGRAVITY) {
            this.viewHeight.set(playerViewHeightDefault);
            return;
        }

        const dt = ticksPerSecond * time.delta;
        if (this.isDead) {
            // Doom player falls 1 unit per tick (or 35 units per second) until 6 units above the ground so...
            this.viewHeightOffset = Math.max(6, this.viewHeightOffset - dt);
            this.viewHeight.set(this.viewHeightOffset);
            return;
        }

        this.viewHeightOffset += this.deltaViewHeight * dt;
        if (this.viewHeightOffset > playerViewHeightDefault) {
            this.viewHeightOffset = playerViewHeightDefault;
            this.deltaViewHeight = 0;
        }
        if (this.viewHeightOffset < playerViewHeightDefaultHalf) {
            this.viewHeightOffset = playerViewHeightDefaultHalf;
            if (this.deltaViewHeight <= 0) {
                this.deltaViewHeight = 1;
            }
        }
        if (this.deltaViewHeight) {
            // small acceleration of delta over time
            this.deltaViewHeight += dt / 4;
        }

        if (this.viewHeightOffset < playerViewHeightDefault && this.deltaViewHeight === 0) {
            this.deltaViewHeight = 1;
        }

        this.bob = Math.min(this.velocity.lengthSq() / dt, playerMaxBob);
        const bob = Math.sin(Math.PI * 2 * bobTime * time.elapsed) * this.bob * .5;

        let viewHeight = this.viewHeightOffset + bob;
        const maxHeight = this.zCeil - 4 - this.position.z;
        this.viewHeight.set(Math.min(maxHeight, viewHeight));
        this.viewHeightNoBob.set(Math.min(maxHeight, this.viewHeightOffset));
    }

    // kind of P_TouchSpecialThing in p_inter.c
    pickup(mobj: MapObject) {
        const pickedUp = mobj.onPickup?.(this, mobj);
        if (pickedUp) {
            // TODO: only play sound for local player, not remote players
            this.map.game.playSound(pickedUp.sound);
            this.hudMessage.set(this.map.game.wad._T(pickedUp.message));
            this.stats.items += mobj.info.flags & MFFlags.MF_COUNTITEM ? 1 : 0;
            this.bonusCount.update(val => val + 6);
            if (pickedUp.removeMapObject) {
                this.map.destroy(mobj);
            }
        }
    }
}

export interface Ammo {
    amount: number;
    max: number;
}

export type AmmoType = keyof PlayerInventory['ammo'];

export interface PlayerInventory {
    armor: number;
    armorType: 0 | 1 | 2;
    ammo: {
        bullets: Ammo;
        shells: Ammo;
        rockets: Ammo;
        cells: Ammo;
    },
    items: {
        invincibilityTicks: number,
        invisibilityTicks: number,
        radiationSuitTicks: number,
        berserkTicks: number,
        nightVisionTicks: number,
        computerMap: boolean,
        berserk: boolean,
    }
    // weapons: chainsaw, fist, pistol, shotgun, [super shotgun,], machine gun, rocket launcher, plasma rifle, bfg
    weapons: InventoryWeapon[];
    // keys
    keys: string; // RYB or RY or B or...
}
