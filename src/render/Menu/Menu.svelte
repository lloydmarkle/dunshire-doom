<script lang="ts" context="module">
    // it feels like this share/optional params stuff is misplaced. Maybe when we get a more functional save game ui
    // we can find a better place for it?
    export function loadOptionalUrlParams(game: Game, params: URLSearchParams) {
        const player = game.map.val.player;

        const yaw = params.has('player-dir') ? parseFloat(params.get('player-dir')) : player.direction;
        player.direction = yaw;
        const pitch = params.has('player-aim') ? parseFloat(params.get('player-aim')) : player.pitch;
        player.pitch = pitch;

        const x = params.has('player-x') ? parseFloat(params.get('player-x')) : player.position.x;
        const y = params.has('player-y') ? parseFloat(params.get('player-y')) : player.position.y;
        const z = params.has('player-z') ? parseFloat(params.get('player-z')) : player.position.z;
        player.position.set(x, y, z);
        player.positionChanged();
    }

    function createShareUrl(game: Game) {
        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.substring(1));

        const player = game.map.val?.player;
        if (player) {
            const pos = player.position;
            params.set('player-x', pos.x.toFixed(2));
            params.set('player-y', pos.y.toFixed(2));
            params.set('player-z', pos.z.toFixed(2));
            params.set('player-aim', player.pitch.toFixed(2));
            params.set('player-dir', player.direction.toFixed(2));
        }

        url.hash = '#' + params.toString();
        return url.toString();
    }

    export const menuCategories = (settingsMenu: MenuSetting[]) => ({
        Normal: settingsMenu.filter(e => e.cat === "normal"),
        Advanced: settingsMenu.filter(e => e.cat === "advanced"),
        Compatibility: settingsMenu.filter(e => e.cat === "compatibility"),
        Debug: settingsMenu.filter(e => e.cat === "debug"),
        Experimental: settingsMenu.filter(e => e.cat === "experimental"),
    });

    export function menuSoundPlayer(audio: AudioContext, audioRoot: AudioNode, soundCache: ReturnType<typeof createSoundBufferCache>) {
        // 16 is more than a reasonable max number of simultaneous sounds
        let channelGain = (1 / 20 * Math.sqrt(Math.log(16)));
        const playSound = (snd: SoundIndex): [AudioBufferSourceNode, GainNode] => {
            if (!soundCache) {
                return;
            }
            const soundNode = audio.createBufferSource();
            soundNode.buffer = soundCache(snd);

            const gainNode = audio.createGain();
            configureGain(gainNode, audio.currentTime, channelGain, soundNode.buffer);
            soundNode.connect(gainNode).connect(audioRoot);
            soundNode.detune.value = randInt(-16, 16) * 4;
            soundNode.start();
            return [soundNode, gainNode];
        };

        const singleSound = (snd: SoundIndex, minDuration = 0) => {
            if (!soundCache) {
                return () => {}
            }

            let startTime: number;
            let interruptLast: () => void;
            return () => {
                const now = audio.currentTime;
                if (interruptLast && (now - startTime) < minDuration) {
                    return;
                }
                if (interruptLast) {
                    interruptLast();
                }

                startTime = now;
                const [soundNode, gainNode] = playSound(snd);
                soundNode.onended = () => interruptLast = null;
                interruptLast = () => {
                    const now = audio.currentTime;
                    if(now - startTime + interruptFadeOut > soundNode.buffer.duration) {
                        // already near the end of the sound so just finish it
                        return;
                    }
                    stopSound(now, gainNode, soundNode);
                };
            }
        };

        const sfx = {
            pstop: singleSound(SoundIndex.sfx_pstop, 0.2),
            pistol: singleSound(SoundIndex.sfx_pistol),
            stnmov: singleSound(SoundIndex.sfx_stnmov, 0.2),
            swtchn: singleSound(SoundIndex.sfx_swtchn),
            swtchx: singleSound(SoundIndex.sfx_swtchx),
        }

        return { channelGain, playSound, singleSound, sfx };
    }

    export function applySoundsToDOM(root: HTMLElement, sounds: ReturnType<typeof menuSoundPlayer>) {
        root.querySelectorAll('.btn').forEach(b => b.addEventListener('click', sounds.sfx.pistol));
        root.querySelectorAll('select').forEach(b => b.addEventListener('change', sounds.sfx.pistol));
        root.querySelectorAll('li').forEach(b => b.addEventListener('pointerenter', sounds.sfx.pstop));
        root.querySelectorAll('.btn').forEach(b => b.addEventListener('pointerenter', sounds.sfx.pstop));
        root.querySelectorAll('input[type="checkbox"]').forEach(b => b.addEventListener('click', sounds.sfx.pistol));
        root.querySelectorAll('input[type="range"]').forEach(b => b.addEventListener('input', sounds.sfx.stnmov));
    }
</script>
<script lang="ts">
    import { fade, fly } from "svelte/transition";
    import { useAppContext, useDoom } from "../DoomContext";
    import MenuItem from "./MenuItem.svelte";
    import CommandPalette from "./CommandPalette.svelte";
    import AppInfo from "../Components/AppInfo.svelte";
    import MapNamePic from "../Components/MapNamePic.svelte";
    import Picture from "../Components/Picture.svelte";
    import { type Game, SoundIndex, data, randInt } from "../../doom";
    import MapStats from "./MapStats.svelte";
    import CheatsMenu from "./CheatsMenu.svelte";
    import KeyboardControlsMenu from "./KeyboardControlsMenu.svelte";
    import TouchControlsMenu from "./TouchControlsMenu.svelte";
    import SaveGameMenu from "./SaveGameMenu.svelte";
    import { Icon } from '@steeze-ui/svelte-icon'
    import { SpeakerWave, SpeakerXMark, VideoCamera, Cube, Eye, User, ArrowsPointingIn, ArrowsPointingOut, GlobeEuropeAfrica } from '@steeze-ui/heroicons'

    const { game, viewSize } = useDoom();
    const { settingsMenu, editor, pointerLock, fullscreen } = useAppContext();
    const { muted, cameraMode, simulate486 } = useAppContext().settings;
    const { intermission, map } = game;
    const settings = menuCategories(settingsMenu);

    const transitionDuration = 200;
    $: touchDevice = matchMedia('(hover: none)').matches;
    // a hack to allow a fullscreen menu for configuring touch controls
    $: showTouchControls = touchDevice && subMenu === 'controls';
    const menuFlyDirection = $viewSize.width > 768 && touchDevice ? '100%' : '-100%';

    // Someday I hope to live in a world where I can use fullscreen API in safari on iPhone
    // https://forums.developer.apple.com/forums/thread/133248
    // https://caniuse.com/fullscreen
    $: isFullscreen = fullscreen.isFullscreen;
    const toggleFullscreen = () => $isFullscreen
        ? fullscreen.releaseFullscreen()
        : fullscreen.requestFullscreen();

    $: episodeEnd = $intermission && $intermission.finishedMap.name.endsWith('M8');
    $: nextEpisodeMap = `E${1 + parseInt(episodeEnd ? $intermission.finishedMap.name[1] : '-1')}M1`;
    $: hasNextEpisode = game.wad.mapNames.includes(nextEpisodeMap);
    function startNextEpisode() {
        game.resetInventory();
        game.startMap(nextEpisodeMap);
        pointerLock.requestLock();
    }

    let shared = false;
    const share: MouseEventHandler<HTMLAnchorElement> = ev => {
        navigator.clipboard.writeText(ev.currentTarget.href);
        shared = true;
    }

    let keyboardActive = false;
    function keydown(ev: KeyboardEvent) {
        keyboardActive = true;
        if (paletteActive || subMenu.length) {
            return;
        }

        const specialKeys = ev.ctrlKey || ev.metaKey;
        if (ev.key.toUpperCase() === 'L' && !specialKeys) {
            toggleSubmenu('load')();
            ev.preventDefault();
        }
        if (ev.key.toUpperCase() === 'S' && !specialKeys) {
            toggleSubmenu('save')();
            ev.preventDefault();
        }
    }
    function keyup(ev: KeyboardEvent) {
        if (paletteActive) {
            return;
        }
        switch (ev.code) {
            case 'Backquote':
            case 'Escape':
                if (deleteMode || textEditMode) {
                    return;
                }
                if (subMenu) {
                    subMenu = '';
                    return;
                }
                resumeGame();
                ev.stopImmediatePropagation();
                break;
        }
    }

    function resumeGame() {
        pointerLock.requestLock();
    }

    let paletteActive = false;

    let deleteMode = false;
    let textEditMode = false;
    let subMenu = '';
    $: if (paletteActive) subMenu = '';
    let subMenuNode: HTMLElement;
    const toggleSubmenu = (menu: string) => () => subMenu = subMenu === menu ? '' : menu;

    import { configureGain, createSoundBufferCache, interruptFadeOut, stopSound } from "../SoundPlayer.svelte";
    import { onMount, tick } from "svelte";
    import type { MenuSetting } from "./menu";
    import type { MouseEventHandler } from "svelte/elements";
    const { audio, soundGain } = useAppContext();
    const { maxSoundChannels } = useAppContext().settings;
    $: soundCache = createSoundBufferCache(audio, game.wad);
    $: menuSounds = menuSoundPlayer(audio, soundGain, soundCache);
    $: menuSounds.channelGain = (1 / 20 * Math.sqrt(Math.log($maxSoundChannels)));
    let menuRoot: HTMLDivElement;
    onMount(() => applySoundsToDOM(menuRoot, menuSounds));
    $: if (subMenuNode) {
        (!subMenu ? menuSounds.sfx.swtchx : menuSounds.sfx.swtchn)();
        tick().then(() => applySoundsToDOM(subMenuNode, menuSounds));
    }
</script>

<svelte:window
    on:keyup={keyup}
    on:keydown={keydown}
    on:pointermove={() => keyboardActive = false}
/>

<div
    transition:fade={{ duration: transitionDuration }}
    on:introstart={menuSounds.sfx.swtchn}
    on:outrostart={menuSounds.sfx.swtchx}
    class:hidden={$editor.active}
    class="absolute inset-0 opacity-50 bg-neutral pointer-events-none"
></div>

<div bind:this={menuRoot}
    class="game-menu absolute top-0 left-0 bottom-0 grid select-none"
    class:keyboard-controls={keyboardActive}
>
    <div transition:fly={{ x: "-100%", duration: transitionDuration }} class="
        bg-honeycomb relative
        w-screen max-w-96 overflow-y-scroll overflow-x-hidden md:z-10
    "
    class:hidden={showTouchControls && subMenu === 'controls'}
    >
        <div class="flex flex-col gap-2 transition-transform pb-16"
            class:menu-go-up={paletteActive}
        >
            <div class="self-center pt-2"><a href="#{game.wad.name}&endoom"><Picture name="M_DOOM" /></a></div>
            <div class="px-2">
                <div class="flex gap-4 items-center pb-2">
                    {#if $intermission}
                        <span>Intermission</span>
                    {:else if $map}
                        <span><MapNamePic name={$map.name} /></span>
                    {/if}
                    <span><Picture name={data.skills.find((sk) => sk.num === game.skill).pic}/></span>
                </div>
                <MapStats map={$map} />
            </div>

            <div class="divider"></div>
            <button class="btn btn-primary uppercase" on:click={resumeGame}>Resume</button>

            {#if hasNextEpisode}
            <button on:click={startNextEpisode} class="btn btn-secondary">Next episode</button>
            {/if}

            {#if $map}
                <button class="btn relative"
                    class:submenu-selected={subMenu === 'load'}
                    on:click={toggleSubmenu('load')}
                >
                    Load
                    <kbd class="absolute right-4 kbd">L</kbd>
                </button>
                <button class="btn relative"
                    class:submenu-selected={subMenu === 'save'}
                    on:click={toggleSubmenu('save')}
                >
                    Save
                    <kbd class="absolute right-4 kbd">S</kbd>
                </button>
            {/if}

            <div class="divider"></div>
            <div class="flex mx-auto join">
                <label class="swap btn btn-lg join-item">
                    <input type="checkbox" bind:checked={$isFullscreen} on:click={toggleFullscreen} />
                    <Icon class="swap-on fill-current" src={ArrowsPointingIn} theme='solid' size="32px"/>
                    <Icon class="swap-off fill-current" src={ArrowsPointingOut} theme='solid' size="32px"/>
                </label>
                <div class="dropdown dropdown-bottom">
                    <div tabindex="0" role="button" class="btn btn-lg join-item"><Icon src={VideoCamera} theme='solid' size="32px"/></div>
                    <ul tabindex="-1" class="dropdown-content z-[1] menu p-2 shadow bg-base-100 rounded-box w-52">
                        <li><button on:click={() => $cameraMode = '1p'}><Icon src={Eye} theme='solid' size="24px"/>First person</button></li>
                        <li><button on:click={() => $cameraMode = '3p'}><Icon src={User} theme='solid' size="24px"/>Third person</button></li>
                        <li><button on:click={() => $cameraMode = 'ortho'}><Icon src={Cube} theme='solid' size="24px"/>Isometric</button></li>
                        <li><button on:click={() => $cameraMode = 'bird'}><Icon src={GlobeEuropeAfrica} theme='solid' size="24px"/>Overhead</button></li>
                    </ul>
                </div>
                <label class="swap btn btn-lg join-item">
                    <input type="checkbox" bind:checked={$muted} />
                    <Icon class="swap-on fill-current" src={SpeakerXMark} theme='solid' size="32px"/>
                    <Icon class="swap-off fill-current" src={SpeakerWave} theme='solid' size="32px"/>
                </label>
                <label class="swap btn btn-lg join-item">
                    <input type="checkbox" bind:checked={$simulate486} />
                    <span class="swap-on text-xs">486ish</span>
                    <span class="swap-off text-xs">Normal</span>
                </label>
            </div>

            <button class="btn w-full relative"
                class:submenu-selected={subMenu === 'settings'}
                on:click={toggleSubmenu('settings')}>
                Settings
                <kbd class="absolute right-4 kbd">/</kbd>
            </button>
            <button class="btn w-full"
                class:submenu-selected={subMenu === 'controls'}
                on:click={toggleSubmenu('controls')}>Controls</button>
            <button class="btn w-full"
                class:submenu-selected={subMenu === 'cheats'}
                on:click={toggleSubmenu('cheats')}>Cheats</button>
        </div>

        {#if !touchDevice}
        <div class:palette-active={paletteActive}>
            <CommandPalette bind:active={paletteActive} ignoreKeyboardInput={subMenu !== ''} />
        </div>
        {/if}

        <div class="fixed w-96 bottom-4 px-2 flex justify-between">
            <AppInfo />
            <div class="text-xs">
                {#if !shared}
                    <a href={createShareUrl(game)} on:click={share}>Share</a>
                {:else}
                    <span class="text-center" transition:fly={{ duration: transitionDuration }}>Url copied to clipboard</span>
                {/if}
            </div>
        </div>
    </div>

    {#if subMenu && !showTouchControls}
    <div bind:this={subMenuNode} class="
        absolute bg-base-100 shadow w-screen max-w-96 rounded-box
        overflow-y-scroll bottom-0 top-0
        pb-80 md:pb-10 md:left-96
        "
        class:delete-mode={deleteMode}
        transition:fly|global={{ x: menuFlyDirection, duration: transitionDuration }}
    >
        <button class="btn btn-secondary w-full sticky top-0 z-20 md:hidden" on:click={() => subMenu = ''}>Back</button>
        {#if subMenu === 'settings'}
            <ul class="menu">
                {#each Object.entries(settings) as [category, values]}
                    <div class="divider sticky my-2 z-10 top-12 md:top-0 bg-base-100">{category}</div>
                    {#each values as item}
                        <li><MenuItem {item} /></li>
                    {/each}
                {/each}

                {#if import.meta.env.DEV}
                <div class="divider sticky my-2 z-10 top-0 bg-base-100">Other</div>
                <li>
                    <label class="label cursor-pointer">
                        <span class="label-text">Inspector</span>
                        <input type="checkbox" class="checkbox" bind:checked={$editor.active} on:change={() => ($editor.selected = null)} />
                    </label>
                </li>
                {/if}
            </ul>
        {:else if subMenu === 'controls'}
            <KeyboardControlsMenu />
        {:else if subMenu === 'cheats'}
            <CheatsMenu player={$map.player} />
        {:else if subMenu === 'save'}
            <SaveGameMenu {menuSounds} {keyboardActive}
                map={$map} mode='save'
                bind:deleteGameMode={deleteMode}
                bind:editMode={textEditMode}
            />
        {:else if subMenu === 'load'}
            <SaveGameMenu {menuSounds} {keyboardActive}
                map={$map} mode='load'
                bind:deleteGameMode={deleteMode}
                bind:editMode={textEditMode}
            />
        {/if}
    </div>
    {/if}
</div>


{#if subMenu === 'controls' && showTouchControls}
    <div
        class="absolute inset-0 z-30"
        transition:fly={{ x: menuFlyDirection, duration: transitionDuration }}
    >
        <div class="absolute inset-0 bg-honeycomb opacity-60 pointer-events-none"></div>
        <div class="relative w-full h-full">
            <TouchControlsMenu bind:subMenu={subMenu} />
        </div>
    </div>
{/if}

<style>
    :global(body):has(.game-menu.keyboard-controls) {
        cursor: none;
    }
    .keyboard-controls {
        pointer-events: none;
    }

    @media (hover: none) {
        .kbd {
            display: none;
        }
    }

    .delete-mode {
        /* cool! ...but fragile during upgrade? */
        --n: 20% .2 40;
        --b3: 80% .4 40;
        --b2: 40% .3 40;
        --b1: 20% .3 40;

        --tw-bg-opacity: 1;
        background-color: oklch(var(--b1) / var(--tw-bg-opacity))
    }

    .submenu-selected {
        background: oklch(var(--b1));
    }

    .palette-active {
        position: absolute;
        top: 1rem;
        width: 100%;
        padding-inline: .5rem;
    }
    .menu-go-up {
        transform: translate(0, -100%);
    }
</style>