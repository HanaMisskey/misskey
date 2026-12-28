/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { expect, test, vi } from 'vitest';
import { createApp, h } from 'vue';
import Post from '@/components/MkPostForm.vue';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: api }));
vi.mock('@/i.js', () => ({ iAmModerator: false, iAmAdmin: false, $i: null, ensureSignin: () => ({ id: 'me', username: 'me', token: 'token' }) }));
vi.mock('@/os.js', () => ({ promiseDialog: vi.fn() }));
vi.mock('@/plugin.js', () => ({ getPluginHandlers: () => [] }));
vi.mock('@/store.js', () => ({ store: { r: { tips: { value: { postForm: true } } }, s: {}, model: () => ({ value: '' }) } }));

/** users/show accepts at most 100 IDs. Restoring a draft must retain all recipients in order. */
test('draft with 101 recipients', async () => {
	const visibleUserIds = Array.from({ length: 101 }, (_, i) => 'u' + i);
	api.mockImplementation(async (_, { userIds }) => userIds.map((id: string) => ({ id, username: id, host: null })));
	localStorage.setItem('drafts', JSON.stringify({ 'note:me': { data: { text: '', visibility: 'specified', visibleUserIds } } }));
	const app = createApp(Post, { autofocus: false, initialVisibility: 'specified' });
	const host = document.createElement('div');
	for (const name of ['MkEllipsis', 'MkTime', 'I18n']) app.component(name, () => null);
	for (const name of ['click-anime', 'tooltip', 'panel']) app.directive(name, {});
	app.component('MkAcct', ({ user }: { user: { id: string } }) => h('output', user.id));
	app.mount(host);
	try {
		await vi.waitFor(() => expect(Array.from(host.querySelectorAll('output'), el => el.textContent)).toEqual(visibleUserIds));
		expect(api.mock.calls.map(([endpoint, { userIds }]) => [endpoint, userIds.length])).toEqual([['users/show', 100], ['users/show', 1]]);
	} finally {
		app.unmount();
		localStorage.removeItem('drafts');
	}
});
