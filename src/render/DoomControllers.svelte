<script lang="ts">
    import { keyboardControls } from "./Controls/KeyboardControls";
    import { mouseControls } from "./Controls/MouseControls";
    import TouchControls from "./Controls/TouchControls.svelte";
    import { keyboardCheatControls } from "./Controls/KeyboardCheatControls";
    import { Icon } from '@steeze-ui/svelte-icon'
    import { Bars3BottomLeft, Map } from '@steeze-ui/heroicons'
    import { useAppContext, useDoom } from "./DoomContext";

    export let paused: boolean;

    const { game, showAutomap } = useDoom();
    const { settings, pointerLock } = useAppContext();
    const { cameraMode, keymap, mouseSensitivity, mouseInvertY, mouseSwitchLeftRightButtons } = settings;
    const touchDevice = matchMedia('(hover: none)').matches;
    const isPointerLocked = pointerLock.isPointerLocked;

    $: map = game.map;
</script>

{#if !paused || $cameraMode === 'svg'}
<div use:keyboardControls={{ input: game.input, showAutomap: $showAutomap, keymap: $keymap }}></div>
<div use:keyboardCheatControls={{ game, showAutomap: $showAutomap }}></div>
{/if}
{#if $isPointerLocked && !touchDevice}
<div use:mouseControls={{ input: game.input, mouseSpeed: $mouseSensitivity, invertY: $mouseInvertY, swapButtons: $mouseSwitchLeftRightButtons }}></div>
{/if}
{#if touchDevice && !paused}
    <div class="absolute top-2 left-2 text-4xl z-10 flex flex-col gap-4">
        <button on:click={() => $isPointerLocked = false}>
            <Icon class="opacity-60" src={Bars3BottomLeft} theme='solid' size="2rem"/>
        </button>
        <button on:click={() => $showAutomap = !$showAutomap}>
            <Icon class="opacity-60" src={Map} theme='outline' size="2rem"/>
        </button>
    </div>
    <TouchControls player={$map?.player} />
{/if}