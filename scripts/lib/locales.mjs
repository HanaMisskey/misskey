import { load } from 'js-yaml';

const ja = 'locales/ja-JP.yml';
const en = 'locales/en-US.yml';
const isLocale = path => /^locales\/.*\.ya?ml$/.test(path);

function dictionary(text) {
	const entries = new Map();
	if (text === undefined) return entries;
	const data = load(text);
	if (data == null) return entries;
	function visit(value, path) {
		if (typeof value === 'string' && path.length) {
			entries.set(JSON.stringify(path), value);
			return;
		}
		if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) {
			throw new Error('翻訳の値は文字列で指定してください: ' + path.join('.'));
		}
		for (const [key, item] of Object.entries(value)) visit(item, [...path, key]);
	}
	visit(data, []);
	return entries;
}

function parameters(text) {
	return [...new Set(text.match(/\{[^}]+\}/g))].sort().join('\n');
}

export function checkLocales({ files, before, after, upstream }) {
	const paths = new Set(files.flatMap(({ from, path }) => [from, path]).filter(isLocale));
	if (upstream) for (const path of upstream.locales) paths.add(path);
	if (!paths.size) {
		console.log('Locales: SKIPPED');
		return true;
	}
	let valid = true;
	const pairs = new Set();
	const result = new Map();
	const fail = (path, message) => {
		console.error(path + ': ' + message);
		valid = false;
	};
	for (const path of paths) {
		try {
			const previous = dictionary(before(path));
			const current = dictionary(after(path));
			result.set(path, current);
			const old = dictionary(upstream?.old(path));
			const incoming = dictionary(upstream?.current(path));
			const keys = new Set([...previous.keys(), ...current.keys(), ...old.keys(), ...incoming.keys()]);
			for (const key of keys) {
				const prior = previous.get(key);
				const next = current.get(key);
				const parts = JSON.parse(key);
				if (old.get(key) !== incoming.get(key)) {
					const forkChanged = prior !== old.get(key) && prior !== incoming.get(key);
					if (forkChanged && next === prior) {
						console.warn(path + ': 本家との差分を維持: ' + parts.join('.'));
					} else if (forkChanged || next !== incoming.get(key)) {
						fail(path, '上流の変更と競合または未反映: ' + parts.join('.'));
					}
					continue;
				}
				if (prior === next) continue;
				if ((path === ja || path === en) && parts[0] === '_hana' && parts.length > 1) {
					if (upstream && prior !== undefined && next === undefined) fail(path, '取り込み中の独自訳の消失: ' + parts.join('.'));
					pairs.add(key);
				} else if (path !== ja) {
					fail(path, '本家管理の翻訳に独自の変更: ' + parts.join('.'));
				}
			}
		} catch (error) {
			fail(path, error.message);
		}
	}
	if (pairs.size && valid) {
		const japanese = result.get(ja) ?? dictionary(after(ja));
		const english = result.get(en) ?? dictionary(after(en));
		for (const key of pairs) {
			const a = japanese.get(key);
			const b = english.get(key);
			if (a === undefined && b === undefined) continue;
			if (!a?.trim() || !b?.trim() || parameters(a) !== parameters(b)) {
				fail(JSON.parse(key).join('.'), '日英の文言または置換引数が一致しません');
			}
		}
	}
	console.log('Locales:', valid ? 'OK' : 'FAIL', '(' + paths.size + ' files, ' + pairs.size + ' bilingual keys)');
	return valid;
}
