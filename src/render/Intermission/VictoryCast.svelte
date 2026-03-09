<script lang="ts">
    import { useDoom } from "../DoomContext";
    import { MapData, MapObjectIndex, MapRuntime, StateIndex } from "../../doom";
    import STText from "../Components/STText.svelte";
    import Picture from "../Components/Picture.svelte";
    import { onMount } from "svelte";

    const { wad, game } = useDoom();
    const tickN = game.time.tickN;

    const yScale = (16 / 10) / (4 / 3);

    let mapData = new MapData(wad.mapLumps.get('MAP30'));
    let map = new MapRuntime('MAP30', mapData, game);
    let castNumber = 0;
    const cast: [MapObjectIndex, string][] = [
        [MapObjectIndex.MT_POSSESSED, wad._T('CC_ZOMBIE')],
        [MapObjectIndex.MT_SHOTGUY, wad._T('CC_SHOTGUN')],
        [MapObjectIndex.MT_CHAINGUY, wad._T('CC_HEAVY')],
        [MapObjectIndex.MT_TROOP, wad._T('CC_IMP')],
        [MapObjectIndex.MT_SERGEANT, wad._T('CC_DEMON')],
        [MapObjectIndex.MT_SKULL, wad._T('CC_LOST')],
        [MapObjectIndex.MT_HEAD, wad._T('CC_CACO')],
        [MapObjectIndex.MT_KNIGHT, wad._T('CC_HELL')],
        [MapObjectIndex.MT_BRUISER, wad._T('CC_BARON')],
        [MapObjectIndex.MT_BABY, wad._T('CC_ARACH')],
        [MapObjectIndex.MT_PAIN, wad._T('CC_PAIN')],
        [MapObjectIndex.MT_UNDEAD, wad._T('CC_REVEN')],
        [MapObjectIndex.MT_FATSO, wad._T('CC_MANCU')],
        [MapObjectIndex.MT_VILE, wad._T('CC_ARCH')],
        [MapObjectIndex.MT_SPIDER, wad._T('CC_SPIDER')],
        [MapObjectIndex.MT_CYBORG, wad._T('CC_CYBER')],
        [MapObjectIndex.MT_PLAYER, wad._T('CC_HERO')],
    ];

    let mobj = map.spawn(cast[castNumber][0], 0, 0);
    let frame: ReturnType<typeof wad.spriteFrames>[0][0];
    onMount(map.events.auto('mobj-updated-sprite', (mo, sprite) => {
        if (mo === mobj) {
            const frames = wad.spriteFrames(sprite.name);
            frame = frames[sprite.frame][0];
        }
    }));

    let allowAttack = false;
    const deathPauseTicks = 15;
    $: if ($tickN) {
        // players are special because the default state (S_PLAY) has no animation so put the player into the run state
        if (mobj.stateIndex === StateIndex.S_PLAY) {
            mobj.setState(StateIndex.S_PLAY_RUN1);
        }
        mobj.tick();

        let attack = false;
        if (!allowAttack) {
            allowAttack = !game.input.attack && !game.input.use;
        } else if (game.input.use || game.input.attack) {
            attack = true;
            allowAttack = false;
        }

        if (mobj.isDead) {
            // This is a hack but I don't have a better idea to tell when the mobj finished their death animation
            if (mobj.stateTics < 0 || mobj.stateIndex === StateIndex.S_NULL) {
                frameCount += 1;
                frame = mobj.stateIndex === StateIndex.S_NULL ? null : frame;
            }
            if (frameCount > deathPauseTicks) {
                frameCount = 0;
                castNumber = (castNumber + 1) % cast.length;
                mobj = map.spawn(cast[castNumber][0], 0, 0);
                mobj.chaseTarget = map.player;
            }
        } else if (attack) {
            frameCount = 0;
            mobj.damage(mobj.health);
        }
    }

    let meleeAttack = true;
    let attacking = false;
    let frameCount = 0;
    // loop through a few frames of walking and a frames of attacking
    $: if (!mobj.isDead) {
        frameCount += 1;

        if (frameCount > 12 && !attacking) {
            attacking = true;
            meleeAttack = !meleeAttack;
            let attackState =
                (meleeAttack ? mobj.info.meleestate : mobj.info.missilestate)
                || (meleeAttack ? mobj.info.missilestate : mobj.info.meleestate);
            mobj.setState(attackState);
        }
        if (frameCount > 24 && attacking) {
            attacking = false;
            frameCount = 0;
        }
    }
</script>

<div class="relative w-[320px] h-[200px] flex justify-center">
    <Picture name="BOSSBACK" />
    {#if frame}
        <div
            class="absolute bottom-[40px]"
            style="transform: scaleX({frame.mirror ? -1 : 1}) scaleY({yScale})"
        >
            <Picture name={frame.name} />
        </div>
    {/if}
    <div class="absolute bottom-[20px]">
        <STText text={cast[castNumber][1]} />
    </div>
</div>