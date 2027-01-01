/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// @ts-check

import { execFileSync } from 'node:child_process';
import { TextDecoder } from 'node:util';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

class GitOperationError extends Error {}

/**
 * Git 子プロセスの終了状態と stderr を1行の診断情報にする。
 *
 * @param {unknown} error
 * @returns {string}
 */
function describeGitFailure(error) {
	if (error === null || typeof error !== 'object') return '';
	const failure = /** @type {{ status?: number | null, stderr?: Buffer | null }} */ (error);
	const details = [];
	if (typeof failure.status === 'number') details.push(`exit ${failure.status}`);
	if (Buffer.isBuffer(failure.stderr)) {
		const stderr = failure.stderr.toString('utf8').replace(/\s+/g, ' ').trim();
		if (stderr !== '') details.push(stderr);
	}
	return details.join(': ');
}

/**
 * Git コマンドを実行し、標準出力を Buffer で返す。
 *
 * @param {string[]} args
 * @param {{ quiet?: boolean }} [options]
 * @returns {Buffer}
 */
export function gitBuffer(args, options = {}) {
	try {
		return execFileSync('git', args, {
			maxBuffer: 64 * 1024 * 1024,
			stdio: ['ignore', 'pipe', options.quiet === true ? 'pipe' : 'inherit'],
		});
	} catch (error) {
		const detail = describeGitFailure(error);
		throw new GitOperationError(`git ${args[0]} を実行できない${detail === '' ? '' : ` — ${detail}`}`);
	}
}

/**
 * Git の標準出力を UTF-8 文字列へ変換する。
 *
 * @param {Buffer} buffer
 * @param {string} context
 * @returns {string}
 */
function decodeGitOutput(buffer, context) {
	try {
		return UTF8_DECODER.decode(buffer);
	} catch {
		throw new GitOperationError(`${context}: Git 出力に UTF-8 でないファイル名が含まれる`);
	}
}

/**
 * Git の改行区切り出力を空行を除いた配列にする。
 *
 * @param {string[]} args
 * @param {{ quiet?: boolean }} [options]
 * @returns {string[]}
 */
export function gitLines(args, options = {}) {
	return decodeGitOutput(gitBuffer(args, options), `git ${args[0]}`)
		.split('\n')
		.filter((line) => line !== '');
}

/**
 * Git の NUL 区切りパス出力を、空白・改行を壊さず配列にする。
 *
 * @param {string[]} args
 * @param {{ quiet?: boolean }} [options]
 * @returns {string[]}
 */
export function gitPaths(args, options = {}) {
	return decodeGitOutput(gitBuffer(args, options), `git ${args[0]}`)
		.split('\0')
		.filter((path) => path !== '');
}
