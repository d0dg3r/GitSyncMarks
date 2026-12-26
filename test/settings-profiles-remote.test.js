import { it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGitHub } from './helpers/fake-github.js';
import { commitTo } from './helpers/fake-network.js';
import { fetchRemoteFileMap } from '../lib/remote-fetch.js';
import { GitHubAPI } from '../lib/providers/github-api.js';
import { createGitProvider } from '../lib/git-provider.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

it('a filtered remote read downloads only the wanted files but lists all', async () => {
  const fake = createFakeGitHub();
  globalThis.fetch = fake.fetch;
  await commitTo(fake, 'alice/marks', {
    'bookmarks/toolbar/a.json': '{"title":"A"}',
    'bookmarks/toolbar/b.json': '{"title":"B"}',
    'bookmarks/profiles/laptop/settings.enc': 'secret',
  });
  fake.requests.length = 0;
  const api = new GitHubAPI('t', 'alice', 'marks', 'main');
  const remote = await fetchRemoteFileMap(api, 'bookmarks', null, (path) => path.endsWith('settings.enc'));
  assert.deepEqual(remote.fileMap, { 'bookmarks/profiles/laptop/settings.enc': 'secret' });
  assert.equal(Object.keys(remote.shaMap).length, 3);
  assert.equal(fake.requests.filter((r) => r.includes('/git/blobs/')).length, 1);
});

for (const provider of ['github', 'gitlab', 'gitea']) {
  const api = () => createGitProvider({
    provider, token: 't', owner: 'o', repo: 'r', branch: 'main', serverUrl: provider === 'gitea' ? 'https://git.test' : '',
  });

  it(`${provider}: only 401 means the token is invalid`, async () => {
    globalThis.fetch = async () => new Response('{}', { status: 401 });
    assert.equal((await api().validateToken()).valid, false);
  });

  it(`${provider}: a lost connection is not an invalid token`, async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(api().validateToken());
  });
}

it('github: a reached rate limit is not an invalid token', async () => {
  globalThis.fetch = async () => new Response('{"message":"API rate limit exceeded"}', {
    status: 403,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1800) },
  });
  await assert.rejects(
    new GitHubAPI('t', 'o', 'r', 'main').validateToken(),
    (err) => err.statusCode === 403
  );
});
