/**
 * Several fake GitHub repositories behind one fetch, plus seeding helpers for tests that run the
 * real sync engine. Adds the Contents API write that createFakeGitHub leaves out: like GitHub,
 * it answers 422 when an existing file is written without its sha.
 */

/** Serve `repos` ("owner/name" → createFakeGitHub()). `hook.before` may answer or delay a request. */
export function installNetwork(repos) {
  const hook = { before: null };
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const method = (init.method || 'GET').toUpperCase();
    calls.push(`${method} ${parsed.pathname}`);
    const forced = await hook.before?.(method, parsed, init);
    if (forced) return forced;
    const key = parsed.pathname.split('/').slice(2, 4).join('/');
    const repo = repos[key];
    if (!repo) return new Response('{"message":"Not Found"}', { status: 404 });
    if (method === 'PUT' && parsed.pathname.includes('/contents/')) {
      const path = decodeURIComponent(parsed.pathname.split('/contents/')[1]);
      const body = JSON.parse(init.body);
      if (repo.files()[path] !== undefined && !body.sha) {
        return new Response('{"message":"\\"sha\\" wasn\'t supplied."}', { status: 422 });
      }
      const sha = await commitTo(repo, key, { [path]: Buffer.from(body.content, 'base64').toString() });
      return new Response(JSON.stringify({ content: { sha: 'x' }, commit: { sha } }), { status: 201 });
    }
    return repo.fetch(url, init);
  };
  return { hook, calls };
}

/** Commit as another device would: path → content, or null to delete. */
export async function commitTo(repo, key, files) {
  const base = `https://api.github.com/repos/${key}/git/`;
  const call = async (method, path, body) =>
    (await repo.fetch(base + path, { method, body: body && JSON.stringify(body) })).json();
  const head = (await call('GET', 'ref/heads/main')).object?.sha;
  const baseTree = head ? (await call('GET', `commits/${head}`)).tree.sha : null;
  const tree = await call('POST', 'trees', {
    base_tree: baseTree,
    tree: Object.entries(files).map(([path, content]) => (content === null ? { path, sha: null } : { path, content })),
  });
  const commit = await call('POST', 'commits', { message: 'other device', tree: tree.sha, parents: [head] });
  if (head) await call('PATCH', 'refs/heads/main', { sha: commit.sha });
  else await call('POST', 'refs', { ref: 'refs/heads/main', sha: commit.sha });
  return commit.sha;
}

export const bookmarkFile = (title) =>
  JSON.stringify({ title, url: `https://${title.toLowerCase()}.test/` }, null, 2);

/** Titles of the bookmark files on a remote, sorted. */
export function remoteTitles(repo) {
  return Object.entries(repo.files())
    .filter(([path]) => path.endsWith('.json') && !/_(order|index)\.json$/.test(path))
    .map(([, content]) => JSON.parse(content).title)
    .sort();
}

/** Store configured profiles (id → repo name) in a fake browser; the first one is active. */
export function seedProfiles(browser, repos) {
  const ids = Object.keys(repos);
  browser.sync.profiles = Object.fromEntries(ids.map((id) => [id, {
    id, name: id, owner: 'alice', repo: repos[id], branch: 'main', filePath: 'bookmarks', gitProvider: 'github',
  }]));
  browser.local.activeProfileId = ids[0];
  browser.local.profileTokens = Object.fromEntries(ids.map((id) => [id, { primary: 'tok' }]));
}
