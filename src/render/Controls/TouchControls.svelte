<script lang="ts">
    import type { EventHandler } from "svelte/elements";
    import { type PlayerMapObject } from "../../doom";
    import type { Action, ActionReturn } from "svelte/action";
    import Picture from "../Components/Picture.svelte";
    import { useAppContext, useDoom } from "../DoomContext";
    import { fade, fly } from "svelte/transition";

    export let player: PlayerMapObject = null;
    export let defaultTouchZonePosition: Point = null;
    export let showDeadZone = false;

    const { game } = useDoom();
    const hasSuperShotgun = Boolean(game.wad.spriteTextureData('SHT2A0'));
    $: tickN = game.time.tickN;
    $: inventory = player?.inventory;
    $: playerWeapons = $inventory?.weapons;
    $: currentWeaponNum = (playerWeapons ?? []).findIndex(p => p?.name === player?.weapon?.val?.name);

    const { settings } = useAppContext();
    const { touchDeadZone, tapTriggerTime, touchLookSpeed, analogMovement, touchAreaSize } = settings;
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
        const update = (params: Params) => {
            invTouchBoxSize = 1 / params.touchAreaSize;
        };
        const destroy = () => {
            node.removeEventListener('pointerdown', touchstart);
            node.removeEventListener('pointermove', touchmove);
            node.removeEventListener('pointerup', touchend);
            node.removeEventListener('pointercancel', touchend);
        }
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
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="absolute inset-0 overflow-hidden">
    <div
        class="opacity-50 h-full flex justify-center items-end"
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