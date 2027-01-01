# HanaMisskey のレビュー

[開発原則](../PRINCIPLES.ja.md)と[作業の入口](../AGENTS.md)を参照する。実際の PR の base と head を比較する。
指摘には該当箇所、発生条件、利用者への影響を示す。変更前から同じ挙動なら区別する。

- フォークで書き起こした独自ファイルに本家の SPDX を要求しない。既存の表示、作者・共同作者は保護する。
- HanamiSearch、HanamiTimeline、HanaMode を区別する。独自翻訳は日英の `_hana` を補完前に照合する。
- [変更別の検証](../docs/hanami/verification.md)から対象を選ぶ。適用済み migration の改変や独自差分の消失に注意する。
- [上流取り込み](../docs/hanami/integration.md)で新たな本家 URL・相互参照を加えない。出典は `Source-Commit` に完全 SHA をインラインコードで記す。
- 秘密情報や未公開の脆弱性を公開しない。レビュー依頼から追加の投稿、マージ、本番変更の許可を推定しない。
