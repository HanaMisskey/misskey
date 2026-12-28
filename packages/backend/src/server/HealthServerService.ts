/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import * as Redis from 'ioredis';
import pg from 'pg';
import type { Config } from '@/config.js';
import { bindThis } from '@/decorators.js';
import { DI } from '@/di-symbols.js';
import { readyRef } from '@/boot/ready.js';
import type { FastifyInstance, FastifyPluginOptions } from 'fastify';

const READINESS_TIMEOUT_MS = 800;
const DB_PHASE_TIMEOUT_MS = READINESS_TIMEOUT_MS / 2;

@Injectable()
export class HealthServerService {
	private readonly readinessPool: pg.Pool;
	private pendingCheck?: Promise<number>;

	constructor(
		@Inject(DI.redis)
		private redis: Redis.Redis,

		@Inject(DI.redisForPub)
		private redisForPub: Redis.Redis,

		@Inject(DI.redisForSub)
		private redisForSub: Redis.Redis,

		@Inject(DI.redisForTimelines)
		private redisForTimelines: Redis.Redis,

		@Inject(DI.redisForReactions)
		private redisForReactions: Redis.Redis,

		@Inject(DI.config)
		config: Config,
	) {
		const { host, port, user, pass, db, extra } = config.db;
		this.readinessPool = new pg.Pool({
			host, port, user, password: pass, database: db,
			...extra,
			max: 1,
			connectionTimeoutMillis: DB_PHASE_TIMEOUT_MS,
			query_timeout: DB_PHASE_TIMEOUT_MS,
		});
		this.readinessPool.on('error', () => {
			// pg は切断された待機接続を自動で破棄するが、リスナーがないとプロセスも終了する。
		});
	}

	private checkDependencies() {
		const response = Promise.withResolvers<number>();
		const timer = setTimeout(() => response.resolve(503), READINESS_TIMEOUT_MS);
		// HTTP の応答期限で共有を解除すると、応答のない接続に PING が蓄積する。
		void Promise.allSettled([
			this.redis.ping(),
			this.redisForPub.ping(),
			this.redisForSub.ping(),
			this.redisForTimelines.ping(),
			this.redisForReactions.ping(),
			this.readinessPool.query('SELECT 1'),
		]).then(results => {
			clearTimeout(timer);
			this.pendingCheck = undefined;
			response.resolve(results.every(result => result.status === 'fulfilled') ? 200 : 503);
		});
		return response.promise;
	}

	@bindThis
	public createServer(fastify: FastifyInstance, options: FastifyPluginOptions, done: (err?: Error) => void) {
		fastify.addHook('onClose', async () => await this.readinessPool.end());
		fastify.get('/', async (request, reply) => {
			reply.header('Cache-Control', 'no-store');
			if (!readyRef.value) {
				reply.code(503);
				return;
			}

			this.pendingCheck ??= this.checkDependencies();
			const status = await this.pendingCheck;
			reply.code(readyRef.value ? status : 503);
		});

		done();
	}
}
