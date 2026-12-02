// Trusted harness configuration loaded from the default branch, never from the candidate.
// Candidate-supplied Jest configuration in package.json is ignored when --config is given.
const root = process.env.HARNESS_ROOT;
if (!root) throw new Error('HARNESS_ROOT is required.');

module.exports = {
  rootDir: root,
  testMatch: ['<rootDir>/tests/unit/**/*.test.cjs'],
  testPathIgnorePatterns: ['/node_modules/'],
  cacheDirectory: process.env.HARNESS_CACHE,
  reporters: ['default'],
  watchman: false,
};
