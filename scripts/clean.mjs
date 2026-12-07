import { rmSync } from 'node:fs';

// Remove the previous build so deleted source files do not linger in dist/.
rmSync(new URL('../dist/', import.meta.url), { recursive: true, force: true });
