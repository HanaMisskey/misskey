# 変更別の検証

## 範囲を確定する

リポジトリ直下で実行する。下の例は統合先が `hanami` の場合。PR では実際の base と head の版を確認する。
比較元がない、古い、または履歴が浅く共通祖先を取れない場合は、別ブランチへ暗黙に切り替えない。

```sh
git status --short --untracked-files=all
git diff --name-status --find-renames origin/hanami...HEAD
git diff --name-status HEAD
git diff --check origin/hanami...HEAD
git diff --check HEAD
```

未追跡の新規ファイルは別に読む。変更したパッケージのディレクトリで対象ファイルを指定して
`pnpm exec eslint --quiet -- <対象パス>` を実行する。対象外の文書に製品のビルドは不要。
文書では相対リンク、コマンドの実在、削除した手順への参照を確認する。

**フォークでの注意**　`scripts/check-shipping.mjs` は SPDX を書き換え、英語の独自翻訳も拒否する。
`scripts/check-spdx.mjs --fix` とともに自動実行しない。
代わりに追加・移動・コピーと既存表示の差分を調べ、[開発原則](../../PRINCIPLES.ja.md)に沿って出典を確認する。
`packages/misskey-js` の MIT 表示も区別する。以下の翻訳確認も含め、手動確認した範囲を報告する。

## 変更に該当する項目を選ぶ

- **Backend**　[テスト手順](../contributing/testing.md)を参照し、隔離した接続先と `.config/test.yml` を確認する。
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
- **翻訳**　補完前の日英 YAML で変更した独自キーを両方向に比較する。重複、片方だけのキー、型、綴り、
  置換引数の過不足と参照元を確認する。削除・改名では旧キーの利用箇所も調べる。
  `pnpm --filter i18n build` で日本語から型を生成し、参照側で `pnpm --filter frontend typecheck` などを実行する。
  対象言語で実際の表示も確認する。`pnpm --filter i18n verify` の成功だけでは照合した証拠にならない。
  [検査処理](../../packages/i18n/scripts/verify.ts)はモジュール直下の `ja-JP` を読むが、
  [辞書の公開先](../../packages/i18n/src/index.ts)は `locales` と `default` であり、比較がゼロ件でも成功し得る。
  また、補完後の辞書だけでは英訳の欠落を検出できない。

終了コード、対象と実行件数を確認する。失敗、同条件の変更前にも出る失敗、未実施を区別する。
対象ゼロやジョブ全体の成功から個々の検査の成功を推定しない。
