/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { changes } from './lib/changes.mjs';

function notices(path, text) {
	const html = /\.(vue|html)$/i.test(path);
	const comments = html ? text.match(/<!--[\s\S]*?-->/g) ?? [] : [text];
	const lines = new Set();
	for (const comment of comments) {
		for (const line of comment.split('\n')) {
			const match = line.trim().match(/^(?:<!--|\/\*+|\/\/|\*|#)?\s*(SPDX-(?:FileCopyrightText|License-Identifier):.+?)\s*(?:\*\/|-->)?$/);
			if (match) lines.add(match[1]);
		}
	}
	return lines;
}

export function checkSpdx({ files, before, after, upstream }) {
	let checked = 0;
	let valid = true;
	for (const { kind, from, path } of files) {
		if (kind === 'D' || !/\.(?:[cm]?[jt]sx?|html|vue|s?css|glsl|sh|py|rs|go)$/i.test(from)) continue;
		const previous = before(from);
		const original = upstream?.current(path);
		if (previous === undefined && original === undefined) continue;
		const current = after(path);
		if (current === undefined) throw new Error('読み取れません: ' + path);
		const required = notices(from, previous ?? '');
		if (original !== undefined) {
			if (previous === upstream.old(from) && current === original) continue;
			for (const line of notices(path, original)) required.add(line);
		}
		if (!required.size) continue;
		checked++;
		const actual = notices(path, current);
		for (const line of required) {
			if (actual.has(line)) continue;
			console.error(path + ': 既存の SPDX 表示が消失または変更されました: ' + line);
			valid = false;
		}
	}
	console.log('SPDX:', valid ? 'OK' : 'FAIL', '(' + checked + ' files with notices)');
	return valid;
}

if (import.meta.main) {
	try {
		process.exitCode = checkSpdx(changes(process.argv.slice(2), true)) ? 0 : 1;
	} catch (error) {
		console.error('SPDX: 検査不能', error.message);
		process.exitCode = 2;
	}
}
