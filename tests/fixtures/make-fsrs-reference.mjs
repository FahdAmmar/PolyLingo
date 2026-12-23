// Produces tests/fixtures/fsrs-reference.json from the open-spaced-repetition reference library.
// Not part of `npm test` (ts-fsrs is not a dependency of the extension):
//   cd /tmp && npm i ts-fsrs && node <repo>/tests/fixtures/make-fsrs-reference.mjs > <repo>/tests/fixtures/fsrs-reference.json
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/');
const { FSRS, generatorParameters, createEmptyCard, Rating, State } = require('ts-fsrs');
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 19, 10, 0, 0);
const GRADES = ['again', 'hard', 'good', 'easy'];
const RATING = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };
const make = (retention) => new FSRS(generatorParameters({ enable_fuzz: false, enable_short_term: true, request_retention: retention }));
const out = { version: require('fs').readFileSync(require.resolve('ts-fsrs').replace(/dist.*$/, 'package.json'), 'utf8').match(/"version": "([^"]+)"/)[1], review: [], firstAnswer: [], paths: [] };

for (const retention of [0.9, 0.85, 0.95]) {
  const f = make(retention);
  for (const stability of [0.5, 3, 10, 30, 90]) for (const difficulty of [2, 5, 8]) for (const days of [0, 1, 5, 20, 60]) {
    const card = { ...createEmptyCard(new Date(NOW - days * DAY)), state: State.Review, stability, difficulty, reps: 4, lapses: 0, last_review: new Date(NOW - days * DAY), due: new Date(NOW), scheduled_days: 5, elapsed_days: days };
    const next = f.repeat(card, new Date(NOW));
    const row = { retention, stability, difficulty, days };
    for (const g of GRADES) { const c = next[RATING[g]].card; row[g] = { stability: c.stability, difficulty: c.difficulty, scheduledDays: c.scheduled_days, state: c.state }; }
    out.review.push(row);
  }
}
const f = make(0.9);
for (const g of GRADES) { const c = f.next(createEmptyCard(new Date(NOW)), new Date(NOW), RATING[g]).card; out.firstAnswer.push({ grade: g, stability: c.stability, difficulty: c.difficulty }); }

// whole paths through the learning steps: [grade, minutes after the previous answer]
for (const path of [[['good', 0], ['good', 10]], [['easy', 0]], [['again', 0], ['good', 1], ['good', 10]], [['good', 0], ['good', 10], ['good', 4 * 1440], ['hard', 9 * 1440], ['again', 20 * 1440], ['good', 10], ['good', 2 * 1440]]]) {
  let card = createEmptyCard(new Date(NOW)); let at = NOW; const steps = [];
  for (const [g, minutes] of path) { at += minutes * 60_000; card = f.next(card, new Date(at), RATING[g]).card; steps.push({ grade: g, minutes, state: card.state, stability: card.stability, difficulty: card.difficulty, scheduledDays: card.scheduled_days, lapses: card.lapses }); }
  out.paths.push({ path, steps });
}
console.log(JSON.stringify(out));
