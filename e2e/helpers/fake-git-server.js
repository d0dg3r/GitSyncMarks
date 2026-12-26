/**
 * Runs the in-memory GitHub of the unit tests behind a local HTTP server and points the
 * extension at it, so whole flows can be tested without an account or a network.
 */

const http = require('http');

/**
 * @param {string[]} repoNames - repositories of the user "alice"
 * @returns {Promise<{ url: string, repos: Record<string, any>, commit: Function, titles: Function, close: Function }>}
 */
async function startFakeServer(repoNames) {
  const { createFakeGitHub } = await import('../../test/helpers/fake-github.js');
  const { commitTo, remoteTitles } = await import('../../test/helpers/fake-network.js');
  const repos = Object.fromEntries(repoNames.map((name) => [name, createFakeGitHub({ repo: name })]));

  const server = http.createServer(async (req, res) => {
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*, authorization',
      'access-control-allow-methods': '*',
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const repo = repos[req.url.split('/')[3]] || Object.values(repos)[0];
    const answer = await repo.fetch(`https://api.github.com${req.url}`, { method: req.method, body: body || undefined });
    res.writeHead(answer.status, { ...cors, 'content-type': 'application/json' });
    res.end(await answer.text());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    repos,
    /** Commit as another device: path → content, or null to delete. */
    commit: (name, files) => commitTo(repos[name], `alice/${name}`, files),
    titles: (name) => remoteTitles(repos[name]),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string[]} repoNames
 */
async function startFakeGit(context, repoNames) {
  const git = await startFakeServer(repoNames);
  const redirect = (target) => {
    const realFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (url, init) => realFetch(String(url).replace('https://api.github.com', target), init);
  };
  await context.addInitScript(redirect, git.url);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(redirect, git.url);
  return git;
}

module.exports = { startFakeGit, startFakeServer };
