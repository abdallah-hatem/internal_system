import { acquireRunLock, assertLocalDatabase, snapshot, resetToSeed } from './database';
import { API_IS_LOCAL, DB_NAME } from './env';

/**
 * Is the run aimed somewhere other than the developer's own API?
 *
 * `API_BASE` points the flow suites at the deployed system. Snapshotting and
 * reseeding localhost around a run that never opens it would destroy a
 * morning's data entry to prepare a database nothing was going to read.
 */
function aimedElsewhere(): boolean {
  return !API_IS_LOCAL;
}

/**
 * Give the suite a known starting point without costing the owner their data.
 *
 * Several tests pick "the first confirmed order" or "a batch with stock", which
 * is only deterministic if the database starts the same way each time. Without
 * this the same test passed alone and failed in a full run, and each time that
 * cost a diagnosis before establishing the code was fine.
 */
export default async function globalSetup() {
  if (aimedElsewhere()) {
    console.log('  [db] not aimed at the local database — it is left untouched');
    return;
  }

  // Only the database DATABASE_URL names (`motorcycle_parts` when unset), and
  // only if it is the local container's. Checked before the lock, so a run
  // aimed at the wrong place stops having touched nothing.
  assertLocalDatabase();
  acquireRunLock();
  const bytes = snapshot();
  console.log(`  [db] ${DB_NAME}: snapshot taken (${(bytes / 1024).toFixed(0)} KB) — restored after the run`);
  resetToSeed();
  console.log(`  [db] ${DB_NAME}: reset to the seeded state`);
}
