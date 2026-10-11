<script lang="ts">
    import type { EventHandler } from "svelte/elements";
    import { HALF_PI, normalizeAngle, ToDegrees, type PlayerMapObject } from "../../doom";
    import type { Action, ActionReturn } from "svelte/action";
    import Picture from "../Components/Picture.svelte";
    import { useAppContext, useDoom } from "../DoomContext";
    import { fade, fly } from "svelte/transition";
    import { ArrowLeftCircle, MapPin, ViewfinderCircle, ArrowPath, CubeTransparent } from "@steeze-ui/heroicons";
    import { Icon } from "@steeze-ui/svelte-icon";
    import { cycleOverlay } from "../Automap/Root.svelte";

    export let player: PlayerMapObject = null;
    export let defaultTouchZonePosition: Point = null;
    export let showDeadZone = false;

    const { game, showAutomap } = useDoom();
    const hasSuperShotgun = Boolean(game.wad.spriteTextureData('SHT2A0'));
    $: tickN = game.time.tickN;
    $: inventory = player?.inventory;
    $: playerWeapons = $inventory?.weapons;
    $: currentWeaponNum = (playerWeapons ?? []).findIndex(p => p?.name === player?.weapon?.val?.name);

    const { settings } = useAppContext();
    const { touchDeadZone, tapTriggerTime, touchLookSpeed, analogMovement, touchAreaSize, automapFollow, automapRotate } = settings;
    $: halfTouchSize = $touchAreaSize / 2;
    const weaponSprites: [string, number, number][] = [
        ['PUNGB0', 26, -5],
        ['SAWGC0', 23, -10],
        ['PISGA0', 25, 0],
        ['SHTGA0', 29, 0],
        ['SHT2A0', 27, 8],
        ['CHGGA0', 14, 0],
        ['MISGB0', 13, -5],
        ['PLSGA0', 17, -7],
        ['BFGGA0', 9, -11],
    ];

    let useButton = false;
    let useLock = false;
    let attackButton = false;
    let attackLock = false;
    $: if ($tickN) {
        game.input.attack = false;
        game.input.use = false;
        if (attackButton || attackLock) {
            game.input.attack = true;
            attackButton = false;
        }
        if (useButton || useLock) {
            game.input.use = true;
            useButton = false;
        }
    }

    function analogClip(val: number) {
        if (Math.abs(val) < $touchDeadZone) {
            return 0;
        }
        const scaled = Math.sign(val) * (Math.abs(val) - $touchDeadZone) / (1 - $touchDeadZone);
        return Math.max(-1, Math.min(1, scaled));
    }

    function dpadClip(val: number) {
        if (Math.abs(val) < $touchDeadZone) {
            return 0;
        }
        return Math.max(-1, Math.min(1, Math.sign(val)));
    }

    type Params = {
        touchAreaSize: number;
        clipFn: (x: number) => number;
        deadZone: number;
    };
    type Point = { x: number, y: number };
    interface TouchState {
        x: number;
        y: number;
        dx: number;
        dy: number;
    }
    interface Attributes {
        'on:tzone-start': EventHandler<CustomEvent<TouchState>>;
        'on:tzone-stop': EventHandler;
        'on:tzone-update': EventHandler<CustomEvent<TouchState>>;
        'on:tzone-tap': EventHandler;
        'on:tzone-lock': EventHandler;
        'on:tzone-unlock': EventHandler;
    }

    const touchZoneControls: Action<HTMLElement, Params, Attributes> = (node, params): ActionReturn<Params, Attributes> => {
        let touchTime = 0;
        let touchActive = false;
        let invTouchBoxSize = 1 / params.touchAreaSize;
        let startPoint = { x: 0, y: 0 };
        let last = { x: 0, y: 0 };
        let eventData = {
            x: 0, y: 0,
            dx: 0, dy: 0,
        }

        const elapsedTime = (ev: UIEvent) => (ev.timeStamp - touchTime) * .001;

        node.addEventListener('pointerdown', touchstart);
        node.addEventListener('pointermove', touchmove);
        node.addEventListener('pointerup', touchend);
        node.addEventListener('pointercancel', touchend);
        const destroy = () => {
            node.removeEventListener('pointerdown', touchstart);
            node.removeEventListener('pointermove', touchmove);
            node.removeEventListener('pointerup', touchend);
            node.removeEventListener('pointercancel', touchend);
        };
        const update = (params: Params) => {
            invTouchBoxSize = 1 / params.touchAreaSize;
        };
        return { update, destroy };

        function touchstart(ev: PointerEvent) {
            ev.preventDefault();
            if (elapsedTime(ev) < 2 * $tapTriggerTime) {
                node.dispatchEvent(new Event('tzone-lock'));
            }
            touchTime = ev.timeStamp;

            // don't start a second tick function if one is already active
            if (!touchActive) {
                requestAnimationFrame(onTick);
            }
            touchActive = true;
            initTouch(ev);
        }

        function touchmove(ev: PointerEvent) {
            ev.preventDefault();
            updateTouch(ev);
        }

        function touchend(ev: PointerEvent) {
            ev.preventDefault();
            if (elapsedTime(ev) < $tapTriggerTime) {
                node.dispatchEvent(new Event('tzone-tap'));
            }
            node.dispatchEvent(new Event('tzone-unlock'));
            node.dispatchEvent(new Event('tzone-stop'));
            touchActive = false;
            eventData.x = eventData.y = 0;
        }

        function initTouch(ev: PointerEvent) {
            // TODO: probably we should track pointerId to manage multitouch better
            const bounds = node.getBoundingClientRect();
            const relativeStart = {
                x: ev.clientX - bounds.x,
                y: ev.clientY - bounds.y,
            };
            node.dispatchEvent(new CustomEvent('tzone-start', { detail: relativeStart }));

            startPoint.x = last.x = eventData.x = ev.clientX;
            startPoint.y = last.y = eventData.y = ev.clientY;
            updateTouch(ev);
        }

        function updateTouch(ev: PointerEvent) {
            eventData.dx = ev.clientX - last.x;
            eventData.dy = ev.clientY - last.y;
            last.x = ev.clientX;
            last.y = ev.clientY;
            eventData.x = params.clipFn((ev.clientX - startPoint.x) * invTouchBoxSize);
            eventData.y = params.clipFn((ev.clientY - startPoint.y) * invTouchBoxSize);
        }

        function onTick() {
            if (!touchActive) {
                return;
            }
            node.dispatchEvent(new CustomEvent('tzone-update', { detail: eventData }));
            requestAnimationFrame(onTick);
            eventData.dx = eventData.dy = 0;
        }
    };

    let showWeaponMenu = false;
    const selectWeapon = (num: number) => () => {
        showWeaponMenu = false;
        if (player.weapon.val.name !== playerWeapons[num].name) {
            player.nextWeapon = playerWeapons[num];
        }
    }

    $: moveStartPoint = defaultTouchZonePosition;
    let movePoint = { x: 50, y: 50 };
    function touchMove(ev: CustomEvent<TouchState>) {
        movePoint.x = (ev.detail.x + 1) * 50;
        movePoint.y = (ev.detail.y + 1) * 50;
        game.input.move.x = ev.detail.x;
        game.input.move.y = -ev.detail.y;
    }
    function moveStop() {
        game.input.move.x = game.input.move.y = 0;
        moveStartPoint = null;
    }

    let lastTime = 0;
    function touchLook(ev: CustomEvent<TouchState>) {
        const { dx, dy } = ev.detail
        const scale = $touchLookSpeed * .2 * Math.sqrt(Math.hypot(dx, dy) / Math.max(1, (ev.timeStamp - lastTime)));
        lastTime = ev.timeStamp;
        game.input.aim.x = dx * scale;
        game.input.aim.y = dy * scale;
    }

    function resetRotation() {
        $automapRotate = !$automapRotate;
        game.map.val.automap.rotation = 0;
    }

    let markIndex = game.map.val?.automap.marks.length ?? 0;
    function dropPin() {
        const map = game.map.val;
        map.player.hudMessage.set(map.game.wad.gameDefinitions.text.M_MAPMARK.replace('%d', (markIndex % 10).toString()));
        map.automap.marks[markIndex++ % 10] = { ...map.automap.viewPosition };
    }

    $: mapAngle = 0;
    type AutomapTouchParams = { active: boolean };
    const automapControls: Action<HTMLElement, AutomapTouchParams> = (node, params): ActionReturn => {
        const moveEpsilon = .2;
        const PIx2 = Math.PI * 2;
        const evCache: PointerEvent[] = [];
        function removeEvent(ev: PointerEvent) {
            const index = evCache.findIndex(e => e.pointerId === ev.pointerId);
            evCache.splice(index, 1);
        }
        let state = { dist: -1, angle: PIx2, mid: { x: 0, y: 0 }, active: false };
        const resetState = () => {
            state.dist = -1;
            state.angle = PIx2;
            state.mid.x = state.mid.y = 0;
        }

        const listenerOpts = { capture: true };
        const update = ({ active }: AutomapTouchParams) => {
            if (!active) {
                destroy();
            } else {
                node.addEventListener('pointerdown', pointerdown, listenerOpts);
                node.addEventListener('pointermove', pointermove, listenerOpts);
                node.addEventListener('pointerup', pointerup, listenerOpts);
                node.addEventListener('pointercancel', pointerup, listenerOpts);
            }
        };
        const destroy = () => {
            node.removeEventListener('pointerdown', pointerdown, listenerOpts);
            node.removeEventListener('pointermove', pointermove, listenerOpts);
            node.removeEventListener('pointerup', pointerup, listenerOpts);
            node.removeEventListener('pointercancel', pointerup, listenerOpts);
        };
        update(params);
        return { destroy, update };

        function pointerup(ev: PointerEvent) {
            removeEvent(ev);
            // If the number of pointers down is less than two then reset diff tracker
            if (evCache.length < 2) {
                resetState();
            }
            if (evCache.length === 0) {
                state.active = false;
            }
        }
        function pointerdown(ev: PointerEvent) {
            evCache.push(ev);
            if (evCache.length === 2) {
                state.mid.x = (evCache[0].clientX + evCache[1].clientX) * .5;
                state.mid.y = (evCache[0].clientY + evCache[1].clientY) * .5;
            }
        }
        function pointermove(ev: PointerEvent) {
            const index = evCache.findIndex(e => e.pointerId === ev.pointerId);
            evCache[index] = ev;

            const map = game.map.val;
            state.active ||= evCache.length === 2 && Boolean(map);
            if (!state.active) {
                return;
            }
            ev.stopPropagation();
            ev.preventDefault();

            const dx = evCache[0].clientX - evCache[1].clientX;
            const dy = evCache[0].clientY - evCache[1].clientY;

            const angle = normalizeAngle(Math.atan2(dy, dx));
            if (!$automapRotate && state.angle < PIx2) {
                const delta = angle - state.angle;
                map.automap.rotation += delta;
                mapAngle = map.automap.rotation;
            }
            state.angle = angle;

            const dist = Math.hypot(dx, dy);
            if (state.dist > 0) {
                const delta = dist - state.dist;
                map.automap.zoom += delta;
            }
            state.dist = dist;

            const mx = (evCache[0].clientX + evCache[1].clientX) * .5;
            const my = (evCache[0].clientY + evCache[1].clientY) * .5;
            const dmx = state.mid.x - mx;
            const dmy = state.mid.y - my;
            if (Math.abs(dmx) > moveEpsilon || Math.abs(dmy) > moveEpsilon) {
                $automapFollow = false;
                const scale = 2400 / map.automap.zoom;
                map.automap.viewPosition.x += scale * (Math.cos(mapAngle) * dmx + Math.cos(mapAngle - HALF_PI) * dmy);
                map.automap.viewPosition.y += scale * (Math.sin(mapAngle) * dmx + Math.sin(mapAngle - HALF_PI) * dmy);
            }
            state.mid.x = mx;
            state.mid.y = my;
        }
    };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="absolute inset-0 overflow-hidden">
    <div
        class="opacity-50 h-full flex justify-center items-end touch-none"
        use:automapControls={{ active: $showAutomap }}
        style:--deadZone="{$touchDeadZone * 100}%"
    >
        <div
            class="absolute top-0 left-0 w-1/2 h-full"
            use:touchZoneControls={{ touchAreaSize: $touchAreaSize, clipFn: $analogMovement ? analogClip : dpadClip, deadZone: $touchDeadZone }}
            on:tzone-start={ev => moveStartPoint = ev.detail}
            on:tzone-tap={() => useButton = true}
            on:tzone-lock={() => useLock = true}
            on:tzone-unlock={() => useLock = false}
            on:tzone-update={touchMove}
            on:tzone-stop={moveStop}
        >
            {#if moveStartPoint}
            <div
                transition:fade
                style:--px="{movePoint.x}%"
                style:--py="{movePoint.y}%"
                style:--opx="{moveStartPoint.x - halfTouchSize}px"
                style:--opy="{moveStartPoint.y - halfTouchSize}px"
                style:--size="{$touchAreaSize}px"
                class="touchGradient border-2 border-accent border-opacity-40 rounded-full"
                class:show-dead-zone={showDeadZone}
                class:extra-active={useButton || useLock}
                class:dpad-move={!$analogMovement}
            ></div>
            {/if}
        </div>

        <div
            class="absolute top-0 right-0 w-1/2 h-full"
            use:touchZoneControls={{ touchAreaSize: $touchAreaSize, clipFn: analogClip, deadZone: 0 }}
            on:tzone-start={ev => lastTime = ev.timeStamp}
            on:tzone-tap={() => attackButton = true}
            on:tzone-lock={() => attackLock = true}
            on:tzone-unlock={() => attackLock = false}
            on:tzone-update={touchLook}
        >
        </div>

        <button title="weapon"
            class="touchGradient rounded-full absolute"
            style="--px:50%; --py:50%; --size:{$touchAreaSize * 1.2}px"
            on:click={() => showWeaponMenu = !showWeaponMenu}
        ></button>
    </div>

    {#if $showAutomap && player}
        <div class="absolute opacity-80 flex flex-col gap-2 p-2 bottom-0 right-0">
        {#if !$automapFollow}
            <button class="btn p-4 w-fit h-fit"
                on:click={() => $automapFollow = true}
            >
                <Icon src={ViewfinderCircle} theme="outline" size="36px" />
            </button>
        {/if}
        <button class="btn p-4 w-fit h-fit relative"
            on:click={resetRotation}
        >
            <div class="rotation" style:--angle="{mapAngle * ToDegrees + 90}deg">
                <Icon src={$automapRotate ? ArrowPath : ArrowLeftCircle} theme='outline' size="36px" />
            </div>
        </button>
        <button class="btn p-4 w-fit h-fit"
            on:click={dropPin}
        >
            <Icon src={MapPin} theme='outline' size="36px" />
        </button>
        <button class="btn p-4 w-fit h-fit"
            on:click={cycleOverlay}
        >
            <Icon src={CubeTransparent} theme='outline' size="36px" />
        </button>
        </div>
    {/if}

    {#if showWeaponMenu && player}
        <div class="absolute bottom-0 grid grid-cols-3 grid-rows-3 place-content-around gap-1 p-4">
            {#each weaponSprites as [spriteName], num}
                {#if hasSuperShotgun || spriteName !== 'SHT2A0'}
                {@const weaponNum = !hasSuperShotgun && num > 3 ? num + 1 : num}
                <button
                    transition:fly|global={{ y: '100%', duration: 100, delay: num * 20 }}
                    class="btn no-animation w-full h-full overflow-hidden"
                    class:selected-weapon={currentWeaponNum === num}
                    class:opacity-0={!playerWeapons[weaponNum]}
                    class:opacity-80={playerWeapons[weaponNum]}
                    disabled={!playerWeapons[weaponNum]}
                    on:click={selectWeapon(num)}
                >
                    <span class="scale-[1.5] translate-y-1/4 pointer-events-none"><Picture name={spriteName} /></span>
                </button>
                {/if}
            {/each}
        </div>
    {/if}
</div>

<style>
    /* https://stackoverflow.com/questions/4472891 */
    :root {
        touch-action: pan-x pan-y;
        user-select: none;
    }

    .rotation {
        transform: rotate(var(--angle, 0));
    }
    .touchGradient {
        --grad-bg: transparent;
        --grad-size: 25%;
        transform: translate(var(--opx), var(--opy));
        background-image: radial-gradient(
            circle at var(--px) var(--py),
            oklch(var(--a)), oklch(var(--a)) var(--grad-size), var(--grad-bg) calc(var(--grad-size) + 5%));
        width: var(--size);
        height: var(--size);
    }

    .dpad-move {
        --grad-size: 40%;
        clip-path: polygon(35% 0%,65% 0%,65% 35%,100% 35%,100% 60%,65% 60%,65% 100%,35% 100%,35% 60%,0% 60%,0% 35%,35% 35%);
        /* background-color: oklch(var(--b1)); */
        border: none;
        border-radius: 0;
    }

    .extra-active {
        --a: var(--s);
        --grad-bg: oklch(var(--b3));
    }

    .show-dead-zone {
        --a: var(--b1);
        --grad-bg: oklch(var(--p));
        --grad-size: var(--deadZone);
    }

    .selected-weapon {
        --btn-color: var(--a);
    }
</style>