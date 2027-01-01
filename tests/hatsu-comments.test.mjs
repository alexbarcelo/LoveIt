import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getHugo, root, toolEnv } from '../scripts/tools.mjs';

const config = html => JSON.parse(html.match(/window\.config=(\{.*?\});/s)[1]);

test('Hatsu comments and the feed use the host of each language', async () => {
  const { binary } = await getHugo();
  const site = mkdtempSync(path.join(os.tmpdir(), 'loveit-hatsu-'));
  try {
    mkdirSync(path.join(site, 'content/posts'), { recursive: true });
    for (const language of ['en', 'es']) {
      writeFileSync(path.join(site, `content/posts/hello.${language}.md`),
        '---\ntitle: "Tom & Jerry"\ndate: 2025-01-02\ntags: [news]\n---\n\nText.\n');
    }
    writeFileSync(path.join(site, 'content/about.en.md'), '---\ntitle: About\n---\n\nText.\n');
    writeFileSync(path.join(site, 'hugo.toml'), [
      `theme = ${JSON.stringify(path.basename(root))}`,
      `themesDir = ${JSON.stringify(path.dirname(root))}`,
      'defaultContentLanguage = "en"',
      '[outputs]',
      'home = ["HTML", "RSS", "jsonfeed"]',
      '[params.page.comment]',
      'enable = true',
      'type = "hatsu"',
      '[params.page.comment.hatsu]',
      'url = "https://hatsu.example/"',
      '[languages.en]',
      'baseURL = "https://en.example.org/"',
      '[languages.es]',
      'baseURL = "https://es.example.org/"',
    ].join('\n'));
    const result = spawnSync(binary, ['--source', site, '--environment', 'production', '--noBuildLock'],
      { cwd: site, env: toolEnv, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const read = file => readFileSync(path.join(site, 'public', file), 'utf8');

    for (const language of ['en', 'es']) {
      const url = `https://${language}.example.org/posts/hello/`;
      const feed = JSON.parse(read(`${language}/feed.json`));
      assert.equal(feed.feed_url, `https://${language}.example.org/feed.json`);
      assert.deepEqual(feed.items.map(item => [item.id, item.url, item.title, item.tags]),
        [[url, url, 'Tom & Jerry', ['News']]]);

      assert.match(read(`${language}/index.html`), /type="?application\/feed\+json"?/);
      const html = read(`${language}/posts/hello/index.html`);
      const id = Buffer.from(url).toString('base64').replaceAll('+', '-').replaceAll('/', '_');
      assert.equal(config(html).comment.mastodon.context, `https://hatsu.example/api/v1/statuses/${id}/context`);
      assert.match(html, /<div id="?mastodon"? class="?comment"?>/);
      assert.ok(html.includes(`https://hatsu.example/posts/${url}`), 'ActivityPub link');
    }
    // A page that is not in the feed has no post to reply to.
    const about = read('en/about/index.html');
    assert.doesNotMatch(about, /id="?mastodon"?|activity\+json/);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
