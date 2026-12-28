import { createVitestConfig } from '@magicians/config/vitest';

export default createVitestConfig({
  test: {
    // Where config installs as built code, Vitest takes its release in as its own, so a test's
    // mock of node:fs reaches it.
    server: { deps: { inline: [/@magicians\/config\/dist\/release/] } },
  },
});
