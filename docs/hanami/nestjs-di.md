# NestJS DI / module 登録パターン

バックエンドで依存先を追加するときの参考資料。バージョンは [package.json](../../packages/backend/package.json) で確認する。

## アーキテクチャ

- **DI コンテナ**: NestJS の `@Injectable()` サービス + Repository (TypeORM) パターン
- **DI トークン**: [`@/di-symbols.js`](../../packages/backend/src/di-symbols.ts) の `DI` から `@Inject(DI.xxx)` で注入
- **ビルド**: `rolldown -c` で `built/` にバンドル。型チェックは `tsc`

## エンドポイント内での DI

API endpoint は `Endpoint<typeof meta, typeof paramDef>` を extends するクラスとして書く。`@Injectable()` を付けてコンストラクタで Repository には DI トークン、Service にはクラスを指定する。

```ts
import { Inject, Injectable } from '@nestjs/common';
import type { NotesRepository } from '@/models/_.js';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { DI } from '@/di-symbols.js';

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,
		// 他にも RoleService, UserEntityService, GlobalEventPublishService 等を必要なだけ inject
	) {
		super(meta, paramDef, async (ps, me) => {
			// this.notesRepository.findOneBy(...) のように使う
		});
	}
}
```

`// eslint-disable-line import/no-default-export` は Endpoint のお約束 (このリポジトリのエンドポイント登録が default export を参照するため)。

## 主要 DI トークン

`@/di-symbols.js` から提供される。代表例:

| トークン | 型 | 用途 |
|---|---|---|
| `DI.notesRepository` | `NotesRepository` | notes テーブルの TypeORM Repository |
| `DI.usersRepository` | `UsersRepository` | users テーブル |
| `DI.driveFilesRepository` | `DriveFilesRepository` | drive_file テーブル |
| `DI.config` | `Config` | アプリ設定 |
| `DI.redis` | `Redis` | Redis クライアント |
| `DI.db` | `DataSource` | TypeORM DataSource (raw SQL を打ちたい時) |

Service 系 (例: `NoteCreateService`, `RoleService`, `UserEntityService`) は **トークン経由ではなく型をそのまま inject** する:

```ts
constructor(
	private roleService: RoleService,
	private userEntityService: UserEntityService,
) {}
```

## Service クラスの書き方

Service は `@Injectable()` を付け、必要な依存をコンストラクタで宣言する。NestJS の module (`packages/backend/src/core/CoreModule.ts` 等) に provider として登録される必要がある。

```ts
@Injectable()
export class MyService {
	constructor(
		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		private roleService: RoleService,
	) {}

	async doSomething(noteId: string) {
		const note = await this.notesRepository.findOneBy({ id: noteId });
		// ...
	}
}
```

新規 Service を追加する場合は **module 側の `providers` 配列にも追加** する必要がある。既存 Service が `CoreModule` に登録されているか確認するのが手っ取り早い。

## 登録先

API は [endpoint-list.ts](../../packages/backend/src/server/api/endpoint-list.ts) から
[登録表](../../packages/backend/src/server/api/endpoint-registry.ts) を経て
[ApiServerService](../../packages/backend/src/server/api/ApiServerService.ts) が読み込む。
[変更別の検証](verification.md)で実際の経路を確認する。
