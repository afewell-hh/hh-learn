const { writeFileSync } = require('node:fs');

// tsconfig.json emits ES modules; only the dist tree needs this marker.
// The repository's .js tooling and dist-lambda output remain CommonJS.
writeFileSync('dist/package.json', '{"type":"module"}\n');
