import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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

test('oral-surgery-drafts routes delegate clinical workflows to a transport-independent service', () => {
  const root = 'src/modules/oral-surgery-drafts';
  const route = readFileSync(`${root}/infrastructure/oral-surgery-draft.routes.ts`, 'utf8');
  const servicePath = `${root}/application/draft.service.ts`;
  assert.ok(existsSync(servicePath), 'application service must be explicit');
  const service = readFileSync(servicePath, 'utf8');
  assert.match(route, /application\/draft\.service\.js/);
  assert.match(route, /application\.[A-Za-z]\w*\s*\(/, 'HTTP handlers must call the application service');
  assert.doesNotMatch(route, /repository\.[A-Za-z]\w*\s*\(/);
  assert.doesNotMatch(route, /\bvalidate(?:Content|OperativeContent|PracticalItems|CorrectionReason)\b/);
  assert.doesNotMatch(service, /from\s+['"](?:express|\.\.\/infrastructure\/)/);
  assert.match(service, /validateContent/);
  assert.match(service, /validateOperativeContent/);
  assert.match(service, /validatePracticalItems/);
});

test('hygiene-preventive-drafts keeps clinical actions in a transport-independent application service', () => {
  const root = 'src/modules/hygiene-preventive-drafts';
  const barrel = readFileSync(`${root}/index.ts`, 'utf8');
  assert.doesNotMatch(barrel, /\b(class|function|interface)\b/, 'barrel must not implement behavior');
  const servicePath = `${root}/application/draft.service.ts`;
  const service = readFileSync(servicePath, 'utf8');
  assert.doesNotMatch(service, /from\s+['"](?:express|pg)['"]|\/infrastructure\/|\bQueryable\b|\bSELECT\b|\bINSERT INTO\b/);
  const route = readFileSync(`${root}/infrastructure/hygiene-preventive-draft.routes.ts`, 'utf8');
  assert.match(route, /application\/draft\.service\.js/);
  assert.match(route, /\bapplication\.[A-Za-z]\w*\s*\(/);
  assert.doesNotMatch(route, /\brepository\.[A-Za-z]\w*\s*\(/);
  assert.doesNotMatch(route, /(?:validateContent|procedureDate|procedureDescription|consentSignerName|consentSignerDocument)\s*\(/);
  const composition = readFileSync('src/bootstrap/routes/clinical.routes.ts', 'utf8');
  assert.match(composition, /createHygienePreventiveDraftRouter\(\{ service: dependencies\.hygienePreventiveDraftService, liveRoles: roleGrantRepository \}\)/);
  assert.doesNotMatch(composition, /createHygienePreventiveDraftRouter\(\{[^}]*repository:/s);
});

for (const module of ['kinesiology-evaluations', 'kinesiology-evolutions', 'patient-assignments', 'assignment-report', 'endodontics-drafts']) {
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
    const routeRoot = module === 'endodontics-drafts' ? `${root}/infrastructure` : `${root}/infrastructure/routes`;
    for (const path of sources(routeRoot).filter(path => module !== 'endodontics-drafts' || path.endsWith('endodontics-draft.routes.ts'))) {
      const content = readFileSync(path, 'utf8');
      assert.doesNotMatch(content, /Pg\w+Repository|repository\.(?:create|edit|submit|reassign|end|list|countByContext)/);
      assert.match(content, /application\//);
      if (module === 'endodontics-drafts') {
        assert.doesNotMatch(content, /\brepository\.[A-Za-z]\w*\s*\(/);
        assert.doesNotMatch(content, /validate(?:Content|TreatmentContent|Attendance|TreatmentDischarge)\(/,
          'clinical validation belongs inside public application actions');
        assert.match(content, /service\./, 'routes delegate clinical actions to the application service');
        const mounts = readFileSync('src/bootstrap/routes/clinical.routes.ts', 'utf8');
        assert.match(mounts, /createEndodonticsDraftRouter\(\{\s*service:\s*dependencies\.endodonticsDraftService\s*\}\)/,
          'production mounts the Endodontics router with only its application service');
      }
    }
  });
}
