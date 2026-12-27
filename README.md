# Idol Site Helper

面向日向坂46 / 櫻坂46 / 乃木坂46 等日本偶像官网的 Edge / Chrome 浏览器扩展（Manifest V3）。

## 主要功能

- **居中手机竖屏浏览**：在当前标签页居中以 390px 竖屏预览（退出不刷新页面），支持日向坂46（含ひなこれ）、櫻坂46（含サクコレ）、`=LOVE`、`≠ME`、`≒JOY`、ローチケ（`l-tike.com`）。
- **日向坂46 FC 路径常驻手机 UA**：通过 `declarativeNetRequest` 自动为日向坂46 特定 FC 路径携带手机 UA，避免桌面端跳转 `about_fanclub`。
- **櫻坂46 官网脚本修复**：修复移动端 `changeimg` 空值报错，恢复折叠面板、日程折叠、轮播与主菜单交互。
- **右键与遮罩解禁**：恢复右键、选择与复制并隐藏防保存遮罩（保留轮播拖拽），支持日向坂46（含ひなこれ）、櫻坂46（含サクコレ）、乃木坂46、`aobazaka46.com`、`hinata-fes2026.com`。
- **首页 Banner 下载**：在日向坂46、櫻坂46、乃木坂46 首页 Banner 悬停时右下角淡入圆形下载按钮（移开 2 秒后渐隐，完成显示绿色勾 5 秒），自动下载原图及 `-01` / `-02` 等移动端或附加版本。
- **经理日记原图工具**：日向坂46 / 櫻坂46 经理日记支持单张下载、全部下载及后台新标签页打开全部原图。
- **批量原图下载**：支持日向坂46 / 櫻坂46 的 HISTORY、MEMBER（按期生编号）、博客正文批量下载原图并自动建子文件夹。
- **GREETING 图与语音下载**：支持日向坂46 / 櫻坂46 成员页与总览页，下载卡片、拍立得及 Brightcove 语音（自动合成为 `.m4a`）。

## 安装方式

1. 从 [Releases](https://github.com/LidoCKT/idol-site-helper/releases) 下载 `idol-site-helper-v1.0.1.zip` 并解压到固定目录（或下载本仓库源码）。
2. 打开 Edge（`edge://extensions/`）或 Chrome（`chrome://extensions/`），开启「开发人员模式」。
3. 点击「加载解压缩的扩展」，选择包含 `manifest.json` 的目录即可。

## 权限说明

- `debugger`：仅在点击「手机竖屏」时附加到当前标签页以设置手机 UA，退出或离开支持域名时自动断开。
- `downloads`：用于保存下载的原图与语音并写入对应子文件夹。
- `declarativeNetRequest`：仅对日向坂46 `/s/official/` 下的特定 FC 路径修改请求 UA 与 Client Hints。
- `host_permissions`：访问日向坂46 / 櫻坂46 / 乃木坂46 官网与 CDN，以及 Brightcove 语音接口与分片域名。

## 注意事项

- 切换「手机竖屏」前请先关闭当前标签页的 DevTools（F12）。
- 本扩展仅用于改善个人浏览体验与合法访问内容的本地备份，不包含任何绕过登录或付费鉴权的功能，请遵守相关网站条款与版权规定。
- 官网改版可能导致部分功能失效，欢迎提交 Issue。

## License

[MIT](./LICENSE)
