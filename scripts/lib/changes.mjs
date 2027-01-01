import { lstatSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gitBuffer, gitLines, gitPaths } from './git.mjs';

function mergeBase(left, right) {
	const bases = gitLines(['merge-base', '--all', left, right]);
	if (bases.length !== 1) throw new Error('共通祖先を一つに特定できません');
	return bases[0];
}

function commit(ref) {
	return gitLines(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'])[0];
}

function changedPaths(base, staged, ci) {
	const fields = gitPaths(['diff', '--name-status', '-z', '-M', '-C', '--find-copies-harder',
		...(staged ? ['--cached'] : []), base, ...(ci ? ['HEAD'] : []), '--']);
	const files = [];
	for (let i = 0; i < fields.length;) {
		const kind = fields[i++][0];
		const from = fields[i++];
		const path = kind === 'R' || kind === 'C' ? fields[i++] : from;
		if (kind === 'U') throw new Error('未解決の競合: ' + path);
		files.push({ kind, from, path });
	}
	if (!staged && !ci) {
		for (const path of gitPaths(['ls-files', '--others', '--exclude-standard', '-z'])) {
			files.push({ kind: 'A', from: path, path });
		}
	}
	return files;
}

function snapshot(revision) {
	const files = new Set(gitPaths(['ls-tree', '-r', '-z', '--name-only', revision]));
	return path => files.has(path) ? gitBuffer(['cat-file', 'blob', revision + ':' + path]).toString() : undefined;
}

function workingFile(path) {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return undefined;
	if (!stat.isFile()) throw new Error('通常ファイルではありません: ' + path);
	return readFileSync(path, 'utf8');
}

export function changes(args, spdxOnly = false) {
	const { values } = parseArgs({ args, options: {
		base: { type: 'string' },
		upstream: { type: 'string' },
		staged: { type: 'boolean' },
		ci: { type: 'boolean' },
		...(spdxOnly ? { check: { type: 'boolean' } } : {}),
	} });
	process.chdir(gitLines(['rev-parse', '--show-toplevel'])[0]);
	const staged = !!values.staged;
	const ci = !!values.ci;
	if (staged && (ci || values.base !== undefined)) throw new Error('--staged の比較元は HEAD です');
	if (ci && values.upstream) throw new Error('CI の取り込み元は upstream/develop から判定します');
	const head = commit('HEAD');
	const ref = values.base ?? process.env.MISSKEY_BASE_REF ?? 'origin/hanami';
	const base = staged ? head : mergeBase(commit(ref), head);
	const files = changedPaths(base, staged, ci);
	const before = snapshot(base);
	let after = workingFile;
	if (ci) after = snapshot(head);
	if (staged) {
		const index = new Set(gitPaths(['ls-files', '-z']));
		after = path => index.has(path) ? gitBuffer(['cat-file', 'blob', ':' + path]).toString() : undefined;
	}
	let sha = values.upstream ?? process.env.MISSKEY_UPSTREAM_SHA;
	if (ci) {
		const common = mergeBase(head, commit('refs/remotes/upstream/develop'));
		sha = common === mergeBase(base, common) ? undefined : common;
	}
	if (sha !== undefined && !/^[0-9a-f]{40}$/.test(sha)) throw new Error('取り込み元には完全な SHA を指定してください');
	let upstream = null;
	if (sha) {
		const ancestor = mergeBase(base, commit(sha));
		upstream = {
			old: snapshot(ancestor),
			current: snapshot(sha),
			locales: gitPaths(['diff', '--no-renames', '--name-only', '-z', ancestor, sha, '--', 'locales']).filter(path => /\.ya?ml$/.test(path)),
		};
	}
	console.log('Base:', staged ? 'HEAD (index)' : ref, base, 'Changes:', files.length);
	if (sha) console.log('Upstream:', sha);
	const integrated = staged && files.some(f => isMigration(f.from) && f.kind !== 'A')
		? snapshot(mergeBase(commit(ref), head))
		: before;
	return { staged, ci, files, before, after, upstream, integrated };
}

function isMigration(path) {
	return /^packages\/backend\/migration\/(?:online\/)?\d+[-_].*\.js$/.test(path);
}

export function checkMigrations({ files, integrated }) {
	let valid = true;
	for (const { from, kind } of files) {
		if (kind === 'A' || kind === 'C' || !isMigration(from) || integrated(from) === undefined) continue;
		console.error(from + ': 統合済み migration は変更せず、新しい migration を追加してください');
		valid = false;
	}
	return valid;
}
