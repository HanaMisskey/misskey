import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const ja = 'locales/ja-JP.yml';
const en = 'locales/en-US.yml';
const fr = 'locales/fr-FR.yml';
const source = 'scripts/original.mjs';
const code = 'console.log(123);\n'.repeat(30);
const notice = '// SPDX-FileCopyrightText: Example\n// SPDX-License-Identifier: MIT\n';
const local = '_hana:\n  existing: "old"\n';
const addition = '  title: "Hello {name}"\n';

function fixture(t, useDefault = false) {
	const cwd = mkdtempSync(join(tmpdir(), 'hanami-check-'));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const env = { ...process.env };
	for (const key in env) {
		if (/^(GIT_|GITHUB_|MISSKEY_)/.test(key)) delete env[key];
	}
	const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
	const write = (file, text) => {
		mkdirSync(dirname(join(cwd, file)), { recursive: true });
		writeFileSync(join(cwd, file), text);
	};
	const commit = () => {
		git('add', '.');
		git('commit', '-qm', 'fixture');
		return git('rev-parse', 'HEAD');
	};
	function check(status, ...args) {
		const run = spawnSync(process.execPath, ['scripts/check-shipping.mjs', ...args], { cwd, env, encoding: 'utf8' });
		assert.equal(run.status, status, run.stdout + run.stderr);
		return run.stdout + run.stderr;
	}
	git('init', '-qb', 'hanami');
	git('config', 'user.name', 'fixture');
	git('config', 'user.email', 'fixture@example.invalid');
	git('config', 'commit.gpgsign', 'false');
	git('config', 'core.hooksPath', '.githooks');
	for (const f of ['check-shipping.mjs', 'check-spdx.mjs', 'lib/git.mjs', 'lib/changes.mjs', 'lib/locales.mjs']) {
		write('scripts/' + f, readFileSync(new URL(f, import.meta.url)));
	}
	symlinkSync(new URL('../node_modules', import.meta.url), join(cwd, 'node_modules'), 'dir');
	write('.gitignore', 'node_modules\n');
	write(ja, local);
	write(en, local);
	write(fr, 'name: "ancien"\n');
	write(source, notice + code);
	const initial = commit();
	git('update-ref', 'refs/remotes/origin/hanami', initial);
	if (!useDefault) env.MISSKEY_BASE_REF = initial;
	return { cwd, check, commit, git, write, env, initial };
}

test('独自ファイルを自動補完せず、既存の権利表示は片方の消失でも拒否する', t => {
	const { cwd, check, write } = fixture(t);
	write('scripts/new.mjs', 'export const value = 1;\n');
	check(0);
	assert.equal(readFileSync(join(cwd, 'scripts/new.mjs'), 'utf8'), 'export const value = 1;\n');
	write(source, notice.split('\n')[1] + '\n' + code);
	check(1);
});

test('改名と同時に取り除いた SPDX を検出する', t => {
	const { git, check, write } = fixture(t);
	git('mv', source, 'scripts/moved.mjs');
	write('scripts/moved.mjs', code);
	check(1);
});

test('比較元は origin/hanami を使い、不明な場合は develop に逃げない', t => {
	const { check, git, commit, write, env, initial } = fixture(t, true);
	write(source, code);
	commit();
	git('branch', 'develop');
	check(1);
	git('update-ref', '-d', 'refs/remotes/origin/hanami');
	check(2);
	env.MISSKEY_BASE_REF = initial;
	check(1);
	check(0, '--base', 'HEAD');
	check(2, '--base', 'missing');
});

test('日英の独自キーを補完前に照合し、片側の不足・空値・型・引数・重複を検出する', t => {
	const { write, check } = fixture(t);
	write(ja, local + addition);
	check(1);
	for (const value of ['""', '42', '"Hello"', '"{name} {extra}"', '"{other}"']) {
		write(en, local + '  title: ' + value + '\n');
		check(1);
	}
	write(en, local + addition + addition);
	check(1);
	write(en, local + '  title: "Welcome {name}"\n');
	check(0);
	write(ja, local);
	check(1);
});

test('未変更の翻訳不足を独自変更の失敗にせず、本家管理キーへの書き込みは拒否する', t => {
	const { write, check, commit } = fixture(t);
	write(ja, local + addition);
	const base = commit();
	write(ja, local + addition + '  next: "new"\n');
	write(en, local + '  next: "new"\n');
	check(0, '--base', base);
	write(en, local + '  next: "new"\nother: "extra"\n');
	check(1, '--base', base);
});

test('本家からの翻訳更新と独自訳の共存、消失、無関係な編集を区別する', t => {
	const { write, check, git, commit, initial } = fixture(t);
	git('switch', '-qc', 'upstream');
	write(fr, 'name: "nouveau"\n');
	write(en, local + 'name: "new"\n');
	const upstream = commit();
	git('switch', '-q', 'hanami');
	write(en, local + addition);
	write(ja, local + addition);
	const base = commit();
	const args = ['--base', base, '--upstream', upstream];
	write(fr, 'name: "nouveau"\n');
	write(en, local + addition + 'name: "new"\n');
	check(0, ...args);
	check(1, '--base', base, '--upstream', initial);
	write(en, local + 'name: "new"\n');
	check(1, ...args);
	write(en, local + addition + 'name: "new"\n');
	write(fr, 'name: "autre"\n');
	check(1, ...args);
});

test('ステージ済みの違反を作業ツリーで隠せず、未ステージの違反は混ぜない', t => {
	const { write, check, git } = fixture(t);
	write(source, code);
	git('add', source);
	write(source, notice + code);
	check(1, '--staged');
	git('add', source);
	write(en, local + addition);
	check(0, '--staged');
	git('add', en);
	write(ja, local + addition);
	check(1, '--staged');
});

test('文書内の記載例と、Vue の実際のヘッダーを区別する', t => {
	const { write, commit, check } = fixture(t);
	const example = '<!-- SPDX-License-Identifier: MIT -->';
	write('guide.md', '```html\n' + example + '\n```\n');
	write('Example.vue', example + '\n<template />\n');
	const base = commit();
	write('guide.md', 'guide\n');
	check(0, '--base', base);
	write('Example.vue', 'SPDX-License-Identifier: MIT\n<template />\n');
	check(1, '--base', base);
});

test('Git が認識したコピー元の権利表示を保護する', t => {
	const { write, check, git } = fixture(t);
	write('scripts/copied.mjs', code);
	git('add', 'scripts/copied.mjs');
	check(1, '--staged');
});

test('コミットでステージ内容を検査し、作業ツリーへの変更は書き戻さない', t => {
	const { cwd, git, write, env } = fixture(t);
	write('.githooks/pre-commit', readFileSync(new URL('../.githooks/pre-commit', import.meta.url)));
	chmodSync(join(cwd, '.githooks/pre-commit'), 0o755);
	write(ja, local + addition);
	git('add', ja);
	write(en, local + addition);
	const failed = spawnSync('git', ['commit', '-qm', 'invalid'], { cwd, env, encoding: 'utf8' });
	assert.equal(failed.status, 1);
	assert.match(failed.stderr, /_hana.title/);
	git('add', en);
	write(en, local);
	git('commit', '-qm', 'valid');
	assert.equal(git('show', 'HEAD:' + en), (local + addition).trim());
	assert.equal(readFileSync(join(cwd, en), 'utf8'), local);
});

test('統合済み migration は変更・削除・改名を拒否し、追加は許可する', t => {
	const { write, commit, check, git } = fixture(t);
	const path = 'packages/backend/migration/1234567890123-example.js';
	write(path, code);
	const base = commit();
	write('packages/backend/migration/2345678901234-other.js', '// new');
	check(0, '--base', base);
	write(path, 'changed');
	check(1, '--base', base);
	git('restore', path);
	git('mv', path, path + '.bak');
	check(1, '--base', base);
	git('rm', '-qf', path + '.bak');
	check(1, '--base', base);
});

test('CI はコミット済み内容だけを検査し、信頼した本家との共通祖先から取り込みを判定する', t => {
	const { write, commit, check, git, initial } = fixture(t);
	write(fr, 'name: "nouveau"\n');
	const upstream = commit();
	git('update-ref', 'refs/remotes/upstream/develop', upstream);
	write(fr, 'name: "local"\n');
	assert.match(check(0, '--ci', '--base', initial), /Merge method: merge/);
	commit();
	check(1, '--ci', '--base', initial);
});

test('本家に既存の空の翻訳ファイルにも翻訳を取り込める', t => {
	const { write, check, commit } = fixture(t);
	write('locales/tl-PH.yml', '---\n');
	const base = commit();
	write('locales/tl-PH.yml', 'name: "Pangalan"\n');
	const incoming = commit();
	check(0, '--base', base, '--upstream', incoming);
});

test('上流更新の取り込み中に日英両方の独自訳を消した場合も拒否する', t => {
	const { write, check, commit, git } = fixture(t);
	git('switch', '-qc', 'upstream');
	write(fr, 'name: "nouveau"\n');
	const sha = commit();
	git('switch', '-q', 'hanami');
	write(fr, 'name: "nouveau"\n');
	write(en, 'other: "A"\n');
	write(ja, 'other: "A"\n');
	assert.match(check(1, '--upstream', sha), /独自訳の消失/);
});

test('初回の独自翻訳は日英のキーを両方追加した場合に限り通る', t => {
	const { write, git, commit, check } = fixture(t);
	git('rm', '-q', en);
	const base = commit();
	write(ja, local + addition);
	check(1, '--base', base);
	write(en, local + addition);
	check(0, '--base', base);
});

test('ビルド後の辞書を実際に検査し、対象ゼロと英訳の置換引数欠落を拒否する', t => {
	const cwd = mkdtempSync(join(tmpdir(), 'hanami-verify-'));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	mkdirSync(join(cwd, 'built'));
	mkdirSync(join(cwd, 'scripts'));
	writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
	writeFileSync(join(cwd, 'scripts/verify.ts'), readFileSync(new URL('../packages/i18n/scripts/verify.ts', import.meta.url)));
	function verify(locales) {
		writeFileSync(join(cwd, 'built/index.js'), 'export const locales = ' + JSON.stringify(locales) + '; export default locales;');
		return spawnSync(process.execPath, ['scripts/verify.ts'], { cwd, encoding: 'utf8' });
	}
	const original = { 'ja-JP': { title: '{name}さん' } };
	assert.equal(verify(original).status, 1);
	const invalid = verify({ ...original, 'en-US': { title: 'Welcome!' } });
	assert.equal(invalid.status, 1);
	assert.match(invalid.stderr, /missing_parameter/);
	assert.equal(verify({ ...original, 'en-US': { title: 'Welcome {name}!' } }).status, 0);
});

test('本家と同じキーを変更した場合は独自訳を残す解決を許し、消失を拒否する', t => {
	const { write, git, check, commit } = fixture(t);
	git('switch', '-qc', 'upstream');
	write(fr, 'name: "upstream"\n');
	const sha = commit();
	git('switch', '-q', 'hanami');
	write(fr, 'name: "fork"\n');
	const args = ['--base', commit(), '--upstream', sha];
	assert.match(check(0, ...args), /name/);
	write(fr, 'name: "upstream"\n');
	check(1, ...args);
});

test('GLSL の著作権表示を保護する', t => {
	const { write, check, commit } = fixture(t);
	write('shader.glsl', '#version 300 es\n' + notice + code);
	const base = commit();
	write('shader.glsl', '#version 300 es\n' + code);
	check(1, '--base', base);
});

test('自動マージでは出自不明の翻訳を拒否し、本家の版が指定された場合だけ取り込む', t => {
	const { write, git, cwd, commit, env } = fixture(t);
	git('switch', '-qc', 'upstream');
	write(fr, 'name: "nouveau"\n');
	const sha = commit();
	git('switch', '-q', 'hanami');
	for (const name of ['pre-merge-commit', 'pre-commit']) {
		write('.githooks/' + name, readFileSync(new URL('../.githooks/' + name, import.meta.url)));
		chmodSync(join(cwd, '.githooks', name), 0o755);
	}
	const merge = ['merge', '--no-ff', '--no-edit', 'upstream'];
	const rejected = spawnSync('git', merge, { cwd, env, encoding: 'utf8' });
	assert.notEqual(rejected.status, 0);
	assert.match(rejected.stderr, /fr-FR/);
	git('merge', '--abort');
	env.MISSKEY_UPSTREAM_SHA = sha;
	git(...merge);
	assert.equal(git('rev-parse', 'HEAD^2'), sha);
});

test('本家との共通祖先が進んでいない独自 PR は squash を案内する', t => {
	const { git, write, initial, check, commit, cwd, env } = fixture(t);
	git('update-ref', 'refs/remotes/upstream/develop', initial);
	write('local.txt', 'fork-only');
	commit();
	env.GITHUB_STEP_SUMMARY = join(cwd, 'summary.md');
	assert.match(check(0, '--ci', '--base', initial), /Merge method: squash/);
	assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'), /squash/);
});
