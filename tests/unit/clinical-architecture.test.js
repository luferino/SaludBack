import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

function sources(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sources(path) : path.endsWith('.ts') ? [path] : [];
  });
}

const modulesRoot = 'src/modules';
const existingExpressTypeImports = new Set([
  'auth/application/reception-pilot-admin-guard.ts',
  'shared/application/authenticated-request.ts',
  'shared/application/guard.ts',
]);

function innerLayer(path) {
  const [, layer] = relative(modulesRoot, path).split(sep);
  return layer;
}

test('all module domain and application layers depend inward', () => {
  const violations = [];
  for (const path of sources(modulesRoot)) {
    const layer = innerLayer(path);
    if (layer !== 'domain' && layer !== 'application') continue;
    const source = readFileSync(path, 'utf8');
    const imports = source.matchAll(/^\s*(?:import|export)(?:[\t ]+[^;'"`]*?\bfrom\s*)?\s*(['"])([^'"\r\n]+)\1/gm);
    for (const [statement, , specifier] of imports) {
      const sourcePath = relative(modulesRoot, path).split(sep).join('/');
      const legacyTypeImport = existingExpressTypeImports.has(sourcePath)
        && /^import\s+type\s*\{\s*Request\s*\}\s+from\s+['"]express['"]$/.test(statement.trim());
      if (legacyTypeImport) continue;
      const target = specifier.startsWith('.') ? innerLayer(join(dirname(path), specifier)) : undefined;
      if (/^(?:express|pg)(?:\/|$)/.test(specifier) || target === 'infrastructure'
          || (layer === 'domain' && target === 'application')) {
        violations.push(`${sourcePath} → ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

for (const module of ['kinesiology-evaluations', 'kinesiology-evolutions', 'patient-assignments', 'assignment-report']) {
  test(`${module} preserves inward dependencies and a compatibility-only barrel`, () => {
    const root = `src/modules/${module}`;
    const barrel = readFileSync(`${root}/index.ts`, 'utf8');
    assert.doesNotMatch(barrel, /\b(class|function|interface)\b/, 'barrel must not implement behavior');
    for (const layer of ['domain', 'application']) {
      const paths = sources(`${root}/${layer}`);
      assert.ok(paths.length > 0, `${layer} must be explicit`);
      for (const path of paths) {
        const content = readFileSync(path, 'utf8');
        assert.doesNotMatch(content, /from\s+['"](?:express|pg)['"]|\/infrastructure\/|\bQueryable\b|\bSELECT\b|\bINSERT INTO\b/);
        if (layer === 'domain') assert.doesNotMatch(content, /\/application\//);
      }
    }
    for (const path of sources(`${root}/infrastructure/routes`)) {
      const content = readFileSync(path, 'utf8');
      assert.doesNotMatch(content, /Pg\w+Repository|repository\.(?:create|edit|submit|reassign|end|list|countByContext)/);
      assert.match(content, /application\//);
    }
  });
}
