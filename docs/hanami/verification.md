# 変更別の検証

## 自動検査の対象

[Hanami checks](../../.github/workflows/hanami-checks.yml) は `hanami` 向け PR と push で動く。
PR は base と GitHub の仮マージ結果の差分を検査する。push は更新前の版と HEAD の共通祖先を基準にする。
取り込み元は HEAD と取得した本家 develop の共通祖先から求める。比較不能なら検査を失敗させる。

- SPDX は[対象のソースファイル](../../scripts/check-spdx.mjs)にある既存の著作権・ライセンス表示の消失や書き換えを検出する。自動挿入はしない。
  Git がコピー・改名と認識できない派生や分割の出典は人が確認する。
- 翻訳は補完前の YAML を読み、変更された日英の `_hana` キーの有無、空値、型、置換引数を照合する。
  本家の変更はキーごとに照合する。双方で同じキーを変更した場合は既存の独自訳を維持すると警告付きで通る。
  独自訳を変える場合は先に別の変更として判断する。日本語以外の本家管理領域への独自編集と取り込み時の独自訳の消失を拒否する。
- 統合済みのタイムスタンプ付き migration の編集・改名・削除を拒否する。

## ローカルで再現する

リポジトリ直下で `node scripts/check-shipping.mjs` を実行する。比較元は `--base <ref>`、
`MISSKEY_BASE_REF`、`origin/hanami` の順に選ぶ。未追跡を含む作業ツリーを検査し、対象パッケージの ESLint も実行する。
本家取り込み時は確認した完全 SHA を `--upstream` で指定する。CI と同じ履歴の検査は
`node scripts/check-shipping.mjs --ci --base <baseのSHA>`。最新の `upstream/develop` が必要になる。
検査器の回帰試験は `node --test scripts/check-shipping.test.mjs`。

[pre-commit](../../.githooks/pre-commit) と [pre-merge-commit](../../.githooks/pre-merge-commit) は
`--staged` で HEAD とインデックスを比較する。本家のマージと競合解消コミットでは
`MISSKEY_UPSTREAM_SHA` に取り込み元の完全 SHA を指定する。フックと CI では作業ツリーの ESLint を除外する。
CI の ESLint は[既存のワークフロー](../../.github/workflows/lint.yml)が担当する。

フックを試す場合は `git -c core.hooksPath=.githooks commit` を使える。
既存フックと競合せず `extensions.worktreeConfig` が有効な環境では、本人の許可を得て
`git config --worktree core.hooksPath .githooks` でその作業ツリーだけに設定できる。
元の設定がなければ `git config --worktree --unset core.hooksPath` で解除できる。

文書では相対リンク、コマンドの実在、削除した手順への参照を確認する。

## 変更に該当する項目を選ぶ

- **Backend**　依存先を変更する場合は [NestJS の登録例](nestjs-di.md) を参照する。[テスト手順](../contributing/testing.md)を参照し、隔離した接続先と `.config/test.yml` を確認する。
  既存の設定を上書きしない。CI の PostgreSQL、Redis、Meilisearch、HanamiSearch のポートは
  [設定生成処理](../../.github/misskey/configure-test.mjs)で決まる。
  `pnpm --filter backend test`、`test:e2e`、`test:fed` から対象を選ぶ。
- **API**　実装と[登録名・パス](../../packages/backend/src/server/api/endpoint-list.ts)の対応、重複を確認する。
  [直接読込](../../packages/backend/src/server/api/endpoint-registry.ts)と[ビルド時の登録](../../packages/backend/lib/endpoint-registry.ts)の違いに注意する。
  実際の経路で匿名・権限不足・許可時の応答、入力の境界、公開フィールドとエラーを検証する。
  公開契約を変更したら `pnpm build-misskey-js-with-types` を実行し、`packages/misskey-js/src/autogen/` の新規ファイルも確認する。
  必要な生成差分を含める。CI の差分通知だけでは一致を保証できない。
- **DB**　統合済み・適用済みの migration を編集・削除・改名せず、新しい migration を追加する。
  必要な場合だけ[生成準備](../../.claude/skills/working-on-backend/scripts/prepare-generate.mjs)を使う。
  このスクリプトはビルドと Compose の DB 起動を行う。設定ファイルの存在だけでは接続先の隔離を保証できない。
  既存データ入りの隔離 DB で up・down、データ保持、ロック、新旧版の読み書き、復旧手順を確認する。
  `pnpm --filter backend check-migrations` は未反映の DDL を調べる。データの復元可能性は別途判断する。
- **UI**　[既存の部品と実装手順](../contributing/frontend.md)を参照する。
  `pnpm --filter frontend test`、`pnpm --filter frontend typecheck` と実画面の操作を変更に合わせて選ぶ。
  キーボード、フォーカス、読み上げ名、無効状態を確認し、表示差が重要ならテーマや Storybook の状態も比べる。
- **翻訳**　`pnpm --filter i18n build` で日本語から型を生成し、`pnpm --filter i18n verify` で
  [補完後の辞書](../../packages/i18n/scripts/verify.ts)を検査する。参照側の型と対象言語の表示を確認する。
  既存の未翻訳キーは変更されるまで差分検査に含まれない。

終了コード、対象と実行件数を確認する。失敗、同条件の変更前にも出る失敗、未実施を区別する。
対象ゼロやジョブ全体の成功から個々の検査の成功を推定しない。
