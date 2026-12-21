// Executes real backend SDKs without making Jira, Confluence, or storage calls.
// Keep the webpack pin aligned with the verified Forge bundler version.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import webpack from 'webpack';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const webpackVersion = require('webpack/package.json').version;
assert.equal(webpackVersion, '5.109.2', 'Use the webpack version pinned for this Forge runtime smoke check');
const entry = path.join(appRoot, 'src', 'index.js');

async function verifyEntry(runtime, label) {
  for (const name of ['handler', 'jiraChanged', 'reconcile', 'rovoLaunchCopy', 'rovoFindClaimsAtRisk', 'rovoExplainHold', 'rovoDraftReviewRequest', 'rovoCanIPromise', 'rovoCheckText']) {
    assert.equal(typeof runtime[name], 'function', `${label}: missing ${name} export`);
  }
  assert.equal((await runtime.rovoLaunchCopy({ workspaceId: 'example' }, {})).status, 'HOLD');
  for (const name of ['rovoFindClaimsAtRisk', 'rovoExplainHold', 'rovoDraftReviewRequest', 'rovoCanIPromise', 'rovoCheckText']) {
    assert.equal((await runtime[name]({}, {})).status, 'HOLD', `${label}: ${name} must hold without a signed-in user`);
  }
  const event = {
    call: { functionKey: 'session', payload: {} },
    context: { accountId: 'spoofed-context-account' }
  };
  const trusted = await runtime.handler(event, {
    principal: { accountId: 'runtime-smoke-account' }
  });
  assert.deepEqual(trusted, {
    ok: true,
    data: { accountId: 'runtime-smoke-account' }
  }, `${label}: session must use the Forge runtime principal`);
  const outsidePanel = await runtime.handler({ call: { functionKey: 'issueDependents', payload: { issueId: '1' } },
    context: { extension: { type: 'confluence:globalPage', issue: { id: '1' } } } }, { principal: { accountId: 'runtime-smoke-account' } });
  assert.equal(outsidePanel.ok, false, `${label}: issue dependents only run in the Jira issue panel`);
  const notesOutsidePage = await runtime.handler({ call: { functionKey: 'releaseNotesCheck', payload: {} },
    context: { extension: { type: 'jira:issuePanel' } } }, { principal: { accountId: 'runtime-smoke-account' } });
  assert.equal(notesOutsidePage.ok, false, `${label}: release notes check only runs from a Confluence page action`);
  const unauthenticated = await runtime.handler(event, {});
  assert.deepEqual(unauthenticated, {
    ok: false,
    error: 'Authentication required'
  }, `${label}: context alone must not authenticate a request`);
  await assert.rejects(runtime.handler({
    call: { functionKey: 'readIssue', payload: { reference: 'CN-1' } },
    context: { accountId: 'spoofed-context-account' }
  }, {}), /^Error: Authentication required$/, `${label}: reject unauthenticated evidence reads before Jira access`);
  console.log(`[forge runtime] ${label}: entry initialization, trusted session, and authentication guards PASS`);
}

await verifyEntry(await import(pathToFileURL(entry).href), 'native ESM');
const bundleDirectory = await mkdtemp(path.join(os.tmpdir(), 'launch-proof-runtime-'));
try {
  // These production/module settings reproduce @forge/bundler 7.4.0's
  // CommonJS/ESM interop. This is a local startup gate, not a cloud deployment.
  const compiler = webpack({
    context: appRoot,
    mode: 'production',
    target: 'node18',
    entry,
    optimization: { minimize: false },
    devtool: false,
    output: {
      path: bundleDirectory,
      filename: 'runtime.cjs',
      libraryTarget: 'commonjs',
      globalObject: 'this'
    },
    node: { __dirname: true },
    performance: false,
    resolve: { extensions: ['.ts', '.tsx', '.js', '.jsx', '.json', '.cjs'] },
    module: { rules: [{ test: /\.m?js$/, resolve: { fullySpecified: false } }] },
    plugins: [
      new webpack.IgnorePlugin({ resourceRegExp: /^encoding$/, contextRegExp: /node-fetch/ }),
      new webpack.IgnorePlugin({ resourceRegExp: /^(bufferutil|utf-8-validate)$/, contextRegExp: /ws\/lib$/ }),
      new webpack.IgnorePlugin({ resourceRegExp: /^dtrace-provider$/, contextRegExp: /bunyan$/ })
    ]
  });
  let stats;
  try {
    stats = await new Promise((resolve, reject) => compiler.run((error, result) => {
      if (error) reject(error);
      else resolve(result);
    }));
  } finally {
    await new Promise((resolve, reject) => compiler.close(error => error ? reject(error) : resolve()));
  }
  assert.ok(stats && !stats.hasErrors(), stats?.toString({ all: false, errors: true }) || 'Webpack returned no build result');
  if (stats.hasWarnings()) console.warn(stats.toString({ all: false, warnings: true }));
  await verifyEntry(require(path.join(bundleDirectory, 'runtime.cjs')), `webpack ${webpackVersion}`);
} finally {
  await rm(bundleDirectory, { recursive: true, force: true });
}
