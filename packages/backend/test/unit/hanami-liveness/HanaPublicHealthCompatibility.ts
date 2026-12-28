/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Test } from '@nestjs/testing';
import Fastify from 'fastify';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DI } from '@/di-symbols.js';
import { HealthServerService } from '@/server/HealthServerService.js';
import { readyRef } from '@/boot/ready.js';

const { Pool, query } = vi.hoisted(() => {
	const query = vi.fn();
	const Pool = vi.fn(class {
		query = query;
		on = vi.fn();
		end = vi.fn();
	});
	return { Pool, query };
});

vi.mock('pg', () => ({ default: { Pool }, Pool }));

/** Oracle: the public health endpoint must reveal no diagnostic details.
 * Existing aggregate status and no-store behavior are compatibility checks.
 * Real HTTP exercises this plugin; application routing is outside this test.
 */
describe('public health privacy and compatibility', () => {
	const originalReady = readyRef.value;
	afterEach(() => { readyRef.value = originalReady; });

	/** Oracle: a probe timeout must not let repeated probes queue more PINGs on a stalled connection.
	 * Once Redis replies, recovery requires a fresh successful probe.
	 */
	test('healthz returns 503 without repeating a stalled PING and probes again after recovery', async () => {
		readyRef.value = true;
		const delayed = Promise.withResolvers<string>();
		const ping = vi.fn(() => delayed.promise);
		query.mockReset().mockResolvedValue({ rows: [{ '?column?': 1 }] });
		const module = await Test.createTestingModule({ providers: [HealthServerService] })
			.useMocker(token => {
				if (token === DI.config) return { db: {} };
				if (token === DI.redis) return { ping };
				return { ping: async () => 'PONG' };
			}).compile();
		const app = Fastify();
		app.register(module.get(HealthServerService).createServer, { prefix: '/healthz' });
		const url = await app.listen({ host: '127.0.0.1', port: 0 });
		const probe = async () => (await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(1000) })).status;
		try {
			expect(await probe()).toBe(503);
			expect(await probe()).toBe(503);
			expect(ping).toHaveBeenCalledTimes(1);
			delayed.resolve('PONG');
			expect(await probe()).toBe(200);
			expect(ping).toHaveBeenCalledTimes(2);
		} finally {
			await app.close();
			await module.close();
		}
	});

	test.each(['healthy', 'not-ready', 'db', 'redis', 'stalled'])('%s public health contains no diagnostics', async failure => {
		readyRef.value = failure !== 'not-ready';
		const leak = 'PRIVATE connection credential worker queue pid';
		const redis = { ping: vi.fn(async () => {
			if (failure === 'redis') throw new Error(leak);
			return 'PONG';
		}) };
		const db = { host: 'health.example', port: 5433, db: 'testdb', user: 'probe', pass: 'test' };
		const ordinaryQuery = vi.fn(async () => { throw new Error('ordinary pool exhausted'); });
		Pool.mockClear();
		query.mockReset().mockImplementation(async () => {
			if (failure === 'db') throw new Error(leak);
			if (failure === 'stalled') return await new Promise(() => {});
			return { rows: [{ '?column?': 1 }] };
		});
		const module = await Test.createTestingModule({ providers: [HealthServerService] })
			.useMocker(token => {
				if (token === DI.config) return { db };
				if (token === DI.db) return { query: ordinaryQuery };
				return redis;
			}).compile();
		const service = module.get(HealthServerService);
		const app = Fastify();
		app.register(service.createServer, { prefix: '/healthz' });
		const url = await app.listen({ host: '127.0.0.1', port: 0 });
		try {
			for (const method of ['GET', 'HEAD']) {
				const response = await fetch(`${url}/healthz?verbose=true`, { method, signal: AbortSignal.timeout(failure === 'stalled' ? 5000 : 1000) });
				expect(response.status).toBe(failure === 'healthy' ? 200 : 503);
				expect(await response.text()).toBe('');
				expect(response.headers.get('cache-control')).toBe('no-store');
				expect(JSON.stringify([...response.headers])).not.toContain(leak);
			}
			// 通常の接続枠が尽きても専用の 1 接続で PostgreSQL の疎通を確認する。
			expect(ordinaryQuery).not.toHaveBeenCalled();
			if (failure === 'healthy') {
				expect(Pool).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
					host: db.host, port: db.port, user: db.user, password: db.pass, database: db.db, max: 1,
				}));
				expect(query).toHaveBeenCalledTimes(2);
				for (const [sql] of query.mock.calls) expect(sql.text ?? sql).toMatch(/^SELECT 1;?$/i);
			}
		} finally {
			await app.close();
			await module.close();
		}
	});
});
