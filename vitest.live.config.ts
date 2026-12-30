import { createLiveConfig } from '@magicians/config/vitest/live-checks';

/**
 * The package's live checks, each a `*.live.ts` file in `live`. No test run reads them, and CI runs
 * none. `vp run live:check` runs them on the real disk of this computer, in temporary folders.
 */
export default createLiveConfig({ test: { name: 'command-line', include: ['live/*.live.ts'] } });
