/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { appendFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execaSync } from 'execa';

import { changes, checkMigrations } from './lib/changes.mjs';
import { checkLocales } from './lib/locales.mjs';
import { checkSpdx } from './check-spdx.mjs';

const LINT_TARGETS = [
	{ root: 'packages/backend', pattern: /^packages\/backend\/(src|test-federation)\/.*\.ts$/ },
	{ root: 'packages/frontend', pattern: /^packages\/frontend\/src\/.*\.(ts|vue)$/ },
	{ root: 'packages/frontend-embed', pattern: /^packages\/frontend-embed\/src\/.*\.(ts|vue)$/ },
	{ root: 'packages/icons-subsetter', pattern: /^packages\/icons-subsetter\/src\/.*\.ts$/ },
	{ root: 'packages/sw', pattern: /^packages\/sw\/src\/.*\.ts$/ },
	...['frontend-shared', 'frontend-builder', 'i18n', 'misskey-js', 'misskey-bubble-game', 'misskey-reversi'].map((name) => ({
		root: `packages/${name}`,
		pattern: new RegExp(`^packages/${name}/.*\\.(js|jsx|ts|tsx)$`),
	})),
	...['changelog-checker', 'diagnostics-backend', 'diagnostics-frontend', 'diagnostics-shared', 'docker-release'].map((name) => ({
		root: `packages-private/${name}`,
		pattern: new RegExp(`^packages-private/${name}/.*\\.(js|jsx|ts|tsx)$`),
	})),
];

class OperationalError extends Error {}

/**
 * パスが存在する通常ファイルかを判定する。
 *
 * @param {string} file
 * @returns {boolean}
 */
function isRegularFile(file) {
	try {
		return statSync(file).isFile();
	} catch (error) {
		if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return false;
		throw new OperationalError(`${file}: ファイル種別を確認できない`);
	}
}

/**
 * 指定ディレクトリでコマンドを実行し、終了コードを返す。
 *
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 * @returns {number}
 */
function runCommand(command, args, cwd) {
	const result = execaSync(command, args, {
		cwd,
		stdio: 'inherit',
		preferLocal: true,
		reject: false,
	});
	if (result.exitCode === undefined) {
		throw new OperationalError(`${command} を実行できない: ${result.shortMessage}`);
	}
	return result.exitCode;
}

/**
 * 子プロセスの終了コードを検査結果の 0・1・2 に正規化する。
 *
 * @param {number} status
 * @returns {0 | 1 | 2}
 */
function normalizeStatus(status) {
	if (status === 0) return 0;
	if (status === 1) return 1;
	return 2;
}

/**
 * 変更ファイルを package ごとに分け、対象限定 ESLint を実行する。
 *
 * @param {string[]} changedFiles
 * @param {string} repoRoot
 * @returns {{ status: 0 | 1 | 2, summary: 'PASS' | 'FAIL' | 'ERROR' | 'SKIPPED' }}
 */
function runChangedFileLint(changedFiles, repoRoot) {
	let ran = false;
	/** @type {0 | 1 | 2} */ let status = 0;

	for (const target of LINT_TARGETS) {
		try {
			const files = changedFiles
				.filter((file) => target.pattern.test(file) && isRegularFile(file))
				.map((file) => file.slice(target.root.length + 1));
			if (files.length === 0) continue;

			ran = true;
			console.log(`Lint: ${target.root} (${files.length} files)`);
			const current = normalizeStatus(runCommand('pnpm', ['exec', 'eslint', '--quiet', '--', ...files], join(repoRoot, target.root)));
			if (current > status) status = current;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.error(`Lint: 検査不能 — ${message}`);
			status = 2;
		}
	}

	if (!ran && status === 0) {
		return { status: 0, summary: 'SKIPPED' };
	}
	return { status, summary: status === 0 ? 'PASS' : status === 1 ? 'FAIL' : 'ERROR' };
}

try {
	const diff = changes(process.argv.slice(2));
	if (diff.ci) {
		const method = diff.upstream ? 'merge' : 'squash';
		const reason = diff.upstream ? '本家の履歴を含むため、マージコミットで祖先を保持します。' : '本家の履歴に進展がないため、フォーク独自の変更としてまとめます。';
		const summary = 'Merge method: ' + method + '\n\n' + reason;
		console.log(summary);
		if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
	}
	const files = diff.files.filter(file => file.kind !== 'D').map(file => file.path);
	const lint = diff.staged || diff.ci ? { status: 0, summary: 'SKIPPED' } : runChangedFileLint(files, process.cwd());
	console.log('Lint:', lint.summary);
	const spdx = checkSpdx(diff);
	const locales = checkLocales(diff);
	const migrations = checkMigrations(diff);
	process.exitCode = Math.max(lint.status, spdx && locales && migrations ? 0 : 1);
} catch (error) {
	console.error('Shipping checks: 検査不能', error.message);
	process.exitCode = 2;
}
