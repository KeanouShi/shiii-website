# shiii.cn · v1.3.0

这个仓库包含两个独立入口。静态首页位于 `public/`，个人物品管理应用「回本了么」位于 `huiben/`。代码支持本机运行和独立服务器部署。启用发布器后，仅推进 `deploy/production` 到已打版本标签的提交才会更新资产站。普通 main 提交不会上线。数据库始终独立于 Git。参见[路线图](ROADMAP.md)。

## 回本了么

[访问资产站](https://asset.shiii.cn/) · [只读示例](https://asset.shiii.cn/#demo) · [更新记录](CHANGELOG.md)

V1.3 使用新的 ¥ 钱币标志。登录前可拖动滑块试算，添加物品时会实时预览日均。物品库按 `/` 搜索，详情支持按时间段查看曲线。点总览中的分类可查看该类物品排行。

物品库提供 59 个可搜索的图标和名称自动匹配。物品库右上角可切换列表，点每行的 ＋ 快速记账。详情图支持左右滑动，费用可以沿用上次的类型和金额。可在「我的 → 版本更新」查看使用说明。

账号和账本存放在运行服务的机器上。不同部署的数据库相互独立。请将 SQLite、导出的账本、照片和备份保存在仓库与网站目录之外。

Mac 双击 [启动回本了么.command](huiben/启动回本了么.command)，打开 [本机页面](http://127.0.0.1:5198/) 或 [只读示例](http://127.0.0.1:5198/#demo)。使用用户名和密码注册。详见[本机使用及备份](huiben/README.md)、[更新记录](CHANGELOG.md)和[部署与回滚](DEPLOYMENT.md)。

进入 `huiben` 后，运行 `node test_cost.js`、`node test_overview.js` 和 `python3 -B -m unittest -v test_server`。服务端测试使用独立临时库，需要在应用依赖之外安装 httpx。

## 静态首页

旅行与生活的个人工具灵感簿。当前版本只展示想法。没有照片上传、位置采集、登录、记账或远程数据库。深浅色偏好只保存在当前浏览器。

### 主站本地预览

双击 `public/index.html`。也可以在项目目录运行以下命令，然后访问 http://127.0.0.1:4173/ 。

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

### 首页文件

- `public/index.html` 包含导航、首页、分类卡片与弹窗文案。
- `public/style.css` 管理布局、手机端和深浅色主题。
- `public/home.js` 负责筛选、弹窗、主题偏好。
- `public/assets/` 存放主视觉、插图与站点图标。海边电车为 AI 创作的场景图。
- `tests/layout.html` 是本地检查页。要运行它，在项目根目录用 `python3 -m http.server 4174 --bind 127.0.0.1`，打开 http://127.0.0.1:4174/tests/layout.html 。每个宽度应有对勾且没有错误项。

### 主站上线

只部署 `public/` 的内容，首页为 `index.html`。没有构建步骤或服务器端依赖。上线前需要单独确认域名指向、Nginx 站点配置及 HTTPS 证书，完成后验证根域名、www 跳转和移动端显示。包内的域名用于页面元信息和站点地图，不会自行发起部署。
