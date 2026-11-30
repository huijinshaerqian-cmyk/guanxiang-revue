# 观象 REVUE · 3 分钟开启云端 24 小时全自动出刊（电脑关机也每天 8 点准时更新）

只需一次性完成下面 3 步，以后即使电脑关机一整月，GitHub 云端也会每天早上 8:00 准时调用你的免费 Gemini API 精选并精译 6 篇深度文章，写入 30 天档案库并自动发布到你的 Netlify 网址。

---

## 第一步：把 `publish` 文件夹传到你的 GitHub 免费仓库
1. 登录 [GitHub](https://github.com/)（没有的话用谷歌邮箱免费注册一个），点右上角 **`+` → New repository**。
2. 仓库名填 **`guanxiang-revue`**（选 Public 或 Private 都可以），直接点 **Create repository**。
3. 复制页面上给你的仓库地址（形如 `https://github.com/你的用户名/guanxiang-revue.git`），发给我，我直接帮你把本地 `publish` 文件夹里的代码推送上去！

---

## 第二步：在 GitHub 填入你的免费 Gemini API Key
1. 打开刚建好的 GitHub 仓库 → 点顶部 **Settings** → 左侧 **Secrets and variables → Actions**。
2. 点绿色按钮 **New repository secret**：
   - **Name** 填：`GEMINI_API_KEY`
   - **Secret** 粘入你刚才在 Google AI Studio 申请的免费 Gemini API Key
   - 点 **Add secret** 保存。

---

## 第三步：把 Netlify 绑定到这个 GitHub 仓库（自动同步上线）
1. 打开你的 Netlify 项目后台：[https://app.netlify.com/projects/guanxiang-revue-hub](https://app.netlify.com/projects/guanxiang-revue-hub)。
2. 点左侧 **Project configuration → Build & deploy → Continuous deployment → Link repository**。
3. 选择 **GitHub** → 选中刚才的 **`guanxiang-revue`** 仓库：
   - **Build command**：留空
   - **Publish directory**：填 `.`（一个英文句点）
   - 点 **Deploy site**！

---

## 如何立刻测试一次？
在 GitHub 仓库顶部点 **Actions** → 左侧选 **Daily AI Curation (08:00 Beijing Time)** → 点右侧 **Run workflow** 按钮，等 20 秒，你的手机和平板刷新 `https://guanxiang-revue-hub.netlify.app` 就能看到自动生成的全新一期并归档进 30 天档案库！
