import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {githubRepository} from '../scripts/repository.ts';
import {exampleNote, EXAMPLE_QUOTE} from '../extension/comments/example.ts';
import {parseAnchor} from '../extension/comments/anchor.ts';
test('Example links use the README passage and never guess a missing repository',()=>{
  assert.equal(exampleNote(undefined,'Welcome'),undefined);
  assert.equal(exampleNote('https://untrusted.example/owner/repo','Welcome'),undefined);
  const example=exampleNote('https://github.com/example/inscribo','Welcome\n#example');
  assert.equal(parseAnchor(example.url).start,EXAMPLE_QUOTE);
  assert.ok(readFileSync('README.md','utf8').includes(EXAMPLE_QUOTE));
  assert.equal(example.comment,'Welcome\n#example');
});
test('Build metadata accepts GitHub HTTPS and SSH remotes without leaking credentials',()=>{
  for(const remote of ['https://github.com/example/inscribo.git','git@github.com:example/inscribo.git','ssh://git@github.com/example/inscribo.git','https://github.com/example/inscribo/']) assert.equal(githubRepository(remote),'https://github.com/example/inscribo');
  for(const remote of [undefined,'','https://token@github.com/example/inscribo','https://github.com.evil.test/example/inscribo','https://github.com/example/inscribo?token=secret','https://github.com/example/..']) assert.equal(githubRepository(remote),undefined);
});
