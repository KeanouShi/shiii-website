# 安装、验收和回滚

## Mac 本机

按 [本机说明](huiben/README.md) 启动。更换版本前先暂停写入、停止服务并备份完整 SQLite 文件。切换到目标标签的独立目录，运行对应版本的启动脚本。数据库保留在应用支持目录。确认登录、物品、费用与汇总正常，再恢复使用。

## 回本了么的生产环境

本项目使用单数域名 `asset.shiii.cn`。以下配置不改变根域名和 www 的解析。应用服务只在服务器本机接受来自反向代理的连接。部署目录与数据目录分开，发布新版本时不要覆盖数据库。

检查服务用 `systemctl status shiii-asset`。在服务器内运行 `curl -fsS -H 'Host: asset.shiii.cn' http://127.0.0.1:5198/api/me`，未登录时应返回 `{"user":null}`。这一检查只验证后端，公网 DNS 和 HTTPS 需要另外验证。

## 发布检查

1. 核对域名、实例、端口及现有服务，备份需要修改的配置，记录当前版本。不要覆盖其他站点。主域名仅提供 public 目录，www 跳转到主域名。
2. 从已核实的版本标签导出 huiben 到独立发布目录。建立专用低权限用户及虚拟环境，安装 requirements.txt，确保系统有时区数据库。仅该用户可以读写独立数据目录，首次部署使用空库。需要迁移时，通过独立加密通道传输，先备份并核对目标库，避免覆盖已有记录。迁移后比对账号和物品，不复制登录会话。
3. 由 systemd 使用该虚拟环境执行 server.py。配置 HUIBEN_DATA_DIR 指向独立数据目录，HUIBEN_ORIGIN 设为 https://asset.shiii.cn，HUIBEN_PORT 使用回环端口 5198。
4. 为子域名单独配置 HTTPS 证书和反向代理，保留 Host，覆盖 X-Forwarded-For 为真实客户端 IP，请求体上限设为 17m。检查配置通过后再平滑重载。只开放代理入口。上线前评估是否限制注册。
5. 核对域名、证书、主页、跳转、应用登录、Secure Cookie 和原有服务。用隔离库测试历史日期结算及后续费用冲突，不在生产库写入样本。

## 回滚

暂停写入并再次备份当前数据库。切回原发布目录和原配置，验证配置后只重启本应用并平滑重载代理。兼容版本继续使用现有数据。如需恢复旧库，先在隔离目录验证备份并核对新增记录，确认无损后再切换。首次部署没有上一版时，停用新增服务并恢复原站点配置，保留数据。复查所有入口和原有服务。

## 生产分支发布（从 V1.1 起）

仅用于已运行 V1 的资产站。与 [Actions](https://docs.github.com/en/actions/reference/security/secure-use) 通过 SSH 推送相比，服务器主动[增量拉取](https://git-scm.com/docs/git-fetch)无需向 GitHub 提供主机密钥，也省去公网 [Webhook 验签入口](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries)。代价是约五分钟等待。仓库写入权限必须严格控制，建议保护 main、deploy/production 和 v* 标签。版本标签校验只核对提交，不提供签名认证。

首次安装需核对原 V1 服务、数据目录、Git、Python 3.11、磁盘空间和脚本哈希。将本地审阅过的 `ops/publish.py` 安装为 root 所有的 `/usr/local/sbin/shiii-publish`，权限 755。运行 `sudo /usr/local/sbin/shiii-publish --install`。此操作安装定时器并立即检查一次。发布器自身更新需重新人工审核安装。主站不参与。

1. 在 main 同步修改 package.json、server.py、static/app.js 与版本测试，更新日志。按 README 回归，另在根目录运行 `python3 -B -m unittest discover -s tests`、`node tests/sale.cjs`、`node tests/catalog.cjs` 和 `node tests/experience.cjs`（需 Chrome 与 playwright-core，分别使用本机 5211、5212 和 5214 端口及临时库）。
V1.4 沿用现有依赖和账本结构。内置图标在浏览器端缓存一天，后续替换同名图标需考虑缓存有效期。发布后在未登录的浏览器中打开只读示例，核对手表试算和总览选日对比。请勿在生产账本创建测试数据。

2. 审核变更并提交。用实际版本号替换下列示例。只有决定上线时才推进生产分支。

```sh
git tag v1.4.0
git push --atomic origin main refs/tags/v1.4.0 HEAD:refs/heads/deploy/production
```

3. 检查 `systemctl status shiii-publish.timer`、`journalctl -u shiii-publish.service -n 25` 和 `sudo cat /var/lib/shiii-publish/state.json`。确认 `curl -fsS https://asset.shiii.cn/api/health` 对应标签和完整 SHA。匿名 /api/vault 应为 401，/server.py 与 /huiben.sqlite3 应为 404。

发布时要求提交在 main 上、从当前版向前推进、标签与版本一致。使用进程锁防止并发，按提交隔离目录和 V1 环境副本，固定依赖清单位于 /var/lib/shiii-publish/runtime.lock。依赖变化需人工审核。升级前用 [SQLite 在线备份](https://www.sqlite.org/backup.html) 保存一致快照到仅 root 可读的发布状态目录。定期检查磁盘和备份。不要自动恢复旧库，也不要将备份提交到 Git。

暂停用 `sudo systemctl disable --now shiii-publish.timer`，确认发布任务已结束。执行 `sudo /usr/local/sbin/shiii-publish --rollback` 恢复上一版本并核对健康。原 V1 仅检查 /api/me 和原服务目录。健康检查失败自动切回原程序，失败 SHA 不再重复安装。修复故障后发布新提交和新标签，用 `sudo systemctl enable --now shiii-publish.timer` 恢复检查。仅支持数据库结构向后兼容的版本。
