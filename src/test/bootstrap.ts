import { performance } from 'perf_hooks';
(global as any).performance = performance;

declare global {
    interface ImportMeta {
        env: { DEV: boolean }
    }
}
import.meta.env = { DEV: true };
if (!process.env.WADROOT) {
    console.error('Missing env variable WADROOT')
    process.exit(1);
}
