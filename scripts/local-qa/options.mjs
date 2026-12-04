// Argument parsing for scripts/local-qa.mjs. Pure: no environment, filesystem, or process access.
// Returns null for every shape the command does not accept; the caller keeps its single refusal message.
export const FIXTURE_SETS = Object.freeze(['hygiene', 'endodontics', 'oral-surgery-prereqs']);

export function parseOptions(args) {
  if (args[0] !== '--disposable') return null;
  let smoke = false;
  let fixtures = 'hygiene';
  let sawFixtures = false;
  for (let index = 1; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--smoke' && !smoke) {
      smoke = true;
    } else if (arg === '--fixtures' && !sawFixtures && FIXTURE_SETS.includes(args[index + 1]) && args[index + 1] !== 'hygiene') {
      fixtures = args[index + 1];
      sawFixtures = true;
      index += 1;
    } else {
      return null;
    }
  }
  return { smoke, fixtures };
}
