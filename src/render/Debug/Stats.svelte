<script lang="ts">
    import { useTask, useThrelte } from '@threlte/core';
    import Stats from 'three/examples/jsm/libs/stats.module';
    import { useAppContext } from '../DoomContext';
    import { useDoomMap } from '../Map/Context.svelte';
    import { MFFlags, type MapObject } from '../../doom';

    const { renderer, renderStage, canvas } = useThrelte();
    const { map } = useDoomMap();
    const { showStats } = useAppContext().settings;
    renderer.info.autoReset = false;

    const moving = new Set<MapObject>();
    $effect(map.events.auto('mobj-updated-position', mo => moving.add(mo)));
    $effect(map.events.auto('mobj-added', mo => moving.add(mo)));
    $effect(map.events.auto('mobj-removed', mo => moving.delete(mo)));
    const isProjectile = (mo: MapObject) => (mo.info.flags & MFFlags.MF_MISSILE) || (mo.info.flags & (MFFlags.MF_NOBLOCKMAP | MFFlags.MF_NOGRAVITY));

    let tickStart = 0;
    let tickTime = 0;
    $effect(map.events.auto('tick-start', () => tickStart = performance.now()));
    $effect(map.events.auto('tick-end', () => tickTime = performance.now() - tickStart));

    const stats = new Stats();
    $effect(() => {
        canvas.parentElement.appendChild(stats.dom);
        return () => canvas.parentElement.removeChild(stats.dom)
    });

    const infoPanel = (fetch: () => number, name: string, foreground: string, background: string) => {
        let max = 0;
        const panel = new Stats.Panel(name, foreground, background);
        stats.addPanel(panel);
        let lastTime = Date.now();

        const updateInfo = () => {
            const now = Date.now()
            if (now - lastTime < 1000) {
                return;
            }
            lastTime = now;
            const value = fetch();
            max = Math.max(max, value);
            panel.update(value, max);
        }
        return { updateInfo };
    }

    const panels = [
        infoPanel(() => moving.values().reduce((count, mo) => count + (!mo.isDead && mo.isMonster ? 1 : 0), 0), 'monsters', 'plum', 'black'),
        infoPanel(() => moving.values().reduce((count, mo) => count + (isProjectile(mo) ? 1 : 0), 0), 'projectiles', 'cornsilk', 'black'),
        infoPanel(() => tickTime, 'tic (ms)', 'deeppink', 'black'),
        infoPanel(() => renderer.info.render.triangles, 'tri', 'darkgrey', 'black'),
        infoPanel(() => renderer.info.render.calls, 'draw', 'darkgrey', 'black'),
    ];
    stats.dom.style.left = null;
    stats.dom.style.right = '0px';
    stats.dom.style.transformOrigin = 'top right';
    stats.dom.style.transform = 'scale(1)';

    const { start, stop } = useTask(() => {
        stats.end();
        panels.forEach(p => p.updateInfo());

        renderer.info.reset();
        stats.begin();
    }, { stage: renderStage, after: 'doom-render' });

    $effect(() => {
        if ($showStats) {
            start();
            stats.dom.style.display = null;
        } else {
            stop();
            stats.dom.style.display = 'none';
        }
    });
</script>
