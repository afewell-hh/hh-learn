const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

// tsconfig.json emits ES modules; only the dist tree needs this marker.
// The repository's .js tooling and dist-lambda output remain CommonJS.
writeFileSync(join(__dirname, '..', 'dist', 'package.json'), '{"type":"module"}\n');
