# AI 原生游戏引擎设计

《AI 原生游戏引擎设计：从调度、能力边界到可审计智能体》v0.2 的 PDF 与在线阅读网站。

- [阅读 PDF](./AI原生游戏引擎设计-从调度能力边界到可审计智能体-v0.2.pdf)
- 在线网站：启用 GitHub Pages 后会显示在仓库的 **Deployments** 与 **Settings → Pages** 中

## 本地预览

PDF 在仓库根目录只保留一份。启动本地站点前，把它复制到站点目录：

```bash
cp "AI原生游戏引擎设计-从调度能力边界到可审计智能体-v0.2.pdf" site/book.pdf
python3 -m http.server 4173 --directory site
```

然后访问 <http://localhost:4173>。`site/book.pdf` 已加入 `.gitignore`，不会重复提交。

## GitHub Pages 部署

推送到 `main` 后，[Pages 工作流](./.github/workflows/pages.yml) 会把 `site/` 和根目录中的 PDF 组合成静态站点并发布。第一次发布前，在仓库 **Settings → Pages → Build and deployment** 中选择 **GitHub Actions**。

网站不依赖构建工具或后端；PDF 阅读器使用随仓库托管的 PDF.js，因此适合直接部署到 GitHub Pages。
