# 贡献与协作指南

本仓库采用轻量的 **Issue → 分支 → PR → 合并** 协作流程。

## 日常流程

1. **先建 Issue**
   在开始改动前创建 Issue（可使用 `Task / Enhancement` 模板），写清目标与验收点。
2. **切分支开发**
   从最新 `main` 切出语义清晰前缀的分支，例如 `feat/...`、`fix/...`、`docs/...`、`chore/...`。
3. **小步提交**
   按独立改动点使用 Conventional Commits（`feat:`、`fix:`、`docs:`、`chore:`）。
4. **本地校验**
   ```sh
   corepack pnpm check
   corepack pnpm test
   corepack pnpm build
   ```
   完整发布前验收可运行 `corepack pnpm verify`。更多开发与部署细节见 [docs/development.md](docs/development.md)。
5. **提 PR 并合并**
   在 PR 描述中使用 `Closes #<编号>` 关联对应 Issue，确认检查通过后执行 Squash 合并并删除分支。
