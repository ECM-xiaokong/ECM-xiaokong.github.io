# 喵の小窝 ~ White Blue

晓空的个人网站：导航页、留言板、讨论区（Giscus）与效果设置面板。纯静态站点，数据通过 Supabase 读写，托管在 GitHub Pages。

## 本地预览

直接用浏览器打开 `index.html` 即可；或在本目录启动任意静态服务器：

```bash
python -m http.server 8000
```

然后访问 `http://localhost:8000`。

## Supabase 配置

1. 在 Supabase 项目的 SQL Editor 中完整运行 `supabase-schema.sql`。它会建表、配置 RLS 和 RPC 函数，并创建公开的图片 bucket `message-images`；其中 `record_site_visit` 用于页脚的访问次数统计。
2. 再运行 `supabase-access-codes.sql` 插入普通/管理员暗号。**该脚本包含明文暗号，运行后请立即从本地删除**，且不要提交到仓库（已在 `.gitignore` 中忽略）。
3. 前端配置在 `supabase-config.js`，当前指向项目的 Supabase URL 与 anon key（anon key 是公开值，不是密钥）。
4. 修改暗号请登录后使用“暗号 → 修改暗号”；修改普通暗号会同时让旧的普通授权 token 失效。

> 若曾把 `supabase-access-codes.sql` 推送到公开仓库，请立即在 Supabase 中删除旧暗号并重新生成。

## 目录说明

- `index.html` / `styles.css` / `script.js`：页面结构、样式与交互。
- `supabase-schema.sql`：数据库表、RLS 策略与 RPC 函数（可提交，勿含明文暗号）。
- `supabase-access-codes.sql`：一次性暗号初始化脚本（勿提交）。
- `Resources/favicon.svg`：轻量 SVG favicon；`Resources/TX.png` 仅用于 iOS 添加到主屏幕与图片回退。
- `404.html`：GitHub Pages 自定义 404 页面。
- `sitemap.xml` / `robots.txt`：给搜索引擎看的站点索引与抓取规则。

## 部署

仓库已配置 CNAME（`xiaokong123.com`）。推送到 GitHub 后，在仓库 Settings → Pages 中选择 `main` 分支根目录即可。更新了 `styles.css` 或 `script.js` 时，记得同步修改 `index.html` 中对应的 `?v=` 版本号以刷新缓存。
