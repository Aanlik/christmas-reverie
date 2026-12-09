<div align="center">

# Christmas Reverie · 星愿奇境

**交互式 3D 圣诞与跨年记忆世界（Web 应用 · Docker / HTTPS 部署版）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.174-black.svg)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-6.2-646CFF.svg)](https://vitejs.dev/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-Local_Offline-00897B.svg)](https://developers.google.com/mediapipe)

在线预览（GitHub Pages · 纯浏览器本地存储模式）：<https://aanlik.github.io/christmas-reverie/>

</div>

---

## 项目简介

**Christmas Reverie · 星愿奇境** 是一个可部署于个人服务器的交互式 3D 圣诞与跨年记忆空间 Web 应用。基于 **Three.js (WebGL2)**、**TypeScript** 与 **Google MediaPipe Hands（全本地同源离线推理，零外部 CDN 依赖）** 独立构建，支持桌面浏览器与手机竖屏浏览，结合鼠标、多点触控、键盘快捷键及单人单/双手摄像头隔空手势，带你漫步星海、点亮照片回忆、绘制星光星座并放飞冬夜星愿。

---

## 核心特性

### 1. 三重形态切换与中心沉浸式视角
- **星河生长开场**：银河波纹底座旋转铺开，领航星沿螺旋路径升起并点亮整棵星钻圣诞树（支持随时跳过或重播）。
- **平滑形态插值（树形 ↔ 星云画廊 ↔ 散落星云）**：GPU 着色器粒子在圣诞树、环绕星云画廊与宽域散落星云之间连续变换。
- **中心沉浸式视角**：切换至「星云画廊」或「散落星云」时，镜头平滑推进至星环中心，带来 360° 照片与星尘环绕的沉浸观感；切回「聚合树形」或「水晶球」时平稳退回外部全景机位。

### 2. 六套高定主题与双节日氛围
- 内置六套可实时切换的视觉主题：**星海银钻（默认）**、**香槟鎏金**、**玫瑰星愿**、**翡翠极光**、**赛博纪元**、**宇宙星核**。
- 支持「**圣诞星愿 / 跨年星愿**」双节日模式与自定义页面主标题、祝福语。

### 3. 私人回忆相册与服务器/本地双存储
- **记忆相册与翻面手记**：支持上传 JPEG / PNG / WebP（最多 25 张，单张 ≤ 20MB，自动缩放至长边 1600px，带实时上传进度条），无上传时展示程序生成的星图占位卡片；点击照片 360° 旋飞聚焦，支持翻面编辑标题、日期与寄语。
- **并发非阻塞加载**：先秒开 3D 场景，再通过 6 路并发超时容错队列拉取服务器照片并并行解码纹理，避免多照片场景下慢网络或单图异常阻塞首屏。
- **服务端 + IndexedDB 自动适配**：连接后端 API（`server/index.mjs`）时自动将照片、主标题、祝福语及礼盒信件持久化到服务器（`/data/memories`）；纯静态环境下自动回退至浏览器 IndexedDB。
- **可控备份与海报导出**：支持导出/导入带严格 Schema 校验的 `.json` 备份，以及一键渲染保存当前场景 `.png` 高清海报。

### 4. 高清照片烟花、水晶球、魔法画笔与许愿池
- **三模式粒子烟花盛典**：
  - **经典星钻烟花**：多波次主题色粒子礼花。
  - **文字粒子祝福**：基于当前中英文祝福语采样生成 3D 文字烟花。
  - **高清照片粒子烟花**：按原图长宽比网格高密度采样（最高 26,000 粒子），配合线性色彩校准、微点着色器与**实时面向摄像机朝向**，每次放飞自动轮换照片。
- **3D 透明水晶球（Crystal Globe）**：进入水晶球模式时关闭外部飘雪，只在球体内飘落大片六瓣雪花。
- **魔法画笔（Magic Brush）**：支持鼠标/手指或食指隔空在屏幕中心锚定绘制 3D 星光星座（开启画笔模式时自动静默其余手势以防误触），支持撤销与持久化。
- **树底神秘礼盒 & 许愿池流星**：设置中每新增一条礼盒信件即在树底动态生成一个圣诞礼盒（最多 12 个）；在许愿池放飞心愿后自动收起弹窗并划过专属愿望流星。

### 5. 本地离线手势识别与可折叠小组件
- **零外部 CDN**：`@mediapipe/tasks-vision` WASM 与 `hand_landmarker.task` 模型全部打包在 `public/mediapipe/` 同源加载，仅在用户主动点击开启后请求本地摄像头。
- **极简可折叠与自动收起**：左上角手势状态栏在首次提示后约 3.2 秒自动收起为不遮挡画面的极简胶囊；开启摄像头预览后支持一键收起/展开，小屏手机端也不占视角。

### 6. 内置八音盒与音乐律动
- 内置 Web Audio API 合成八音盒旋律，同时支持导入本地音乐（MP3 / WAV / OGG），通过真实 `AnalyserNode` 频谱能量驱动银河波纹底座律动。

---

## 交互操作指南

### 摄像头单人手势（需 HTTPS 或本地 localhost）

| 手势 | 动作效果 |
|---|---|
| 🖐 张掌 | 散开为散落星云（星云/散落态移动手掌旋转；看图时退出） |
| ✊ 握拳 / 抓取 | 从散落星云恢复原树形 / 星云画廊，或关闭照片 / 水晶球 |
| 👋 手掌左右挥动 | 切换下一套 / 上一套视觉主题 |
| 👌 捏合 | 抓取 / 切换下一张回忆照片（魔法画笔模式下结束并保存星座） |
| ✌️ 比耶 | 随机绽放经典 / 文字 / 照片烟花盛典 |
| ☝️← 单指左划 | 召唤钻石流星雨（画笔模式下自动静默） |
| 🙌 双手掌距 | 平滑缩放视角 |
| 🙏 双手合拢 | 进入 / 退出 3D 水晶球 |
| 🫶 双手比心 | 触发星光爱心粒子彩蛋 |

### 手机 / 平板触屏手势

| 触屏操作 | 效果 |
|---|---|
| 单指拖动 / 双指捏合 | 旋转视角 / 缩放画面 |
| 双击画布空白处 | 循环切换「聚合树形 → 星云画廊 → 散落星云」（水晶球模式下双击退出） |
| 双指同时轻点画布 | 一键散落星云 / 聚拢恢复原形态 |
| 三指同时轻点画布 | 随机绽放烟花盛典 |
| 轻点照片 / 树底礼盒 | 打开照片记忆卡或拆开礼盒信件 |
| 照片弹窗左右滑动 / 轻点照片 | 切换上一张 / 下一张；翻面写冬日寄语 |

### 键盘快捷键

- `Space`：跳过开场 / 形态切换
- `G`：聚焦当前照片 / 切换下一张
- `Esc`：关闭弹窗 / 退出照片聚焦 / 水晶球 / 画笔 / 烟花
- `F`：全屏 · `H`：隐藏/显示界面 · `M`：静音 · `R`：重播开场 · `方向键`：旋转视角

---

## 技术栈与目录结构

- **前端核心**：TypeScript 5.8 · Vite 6.2 · Three.js 0.174 · MediaPipe Tasks Vision
- **测试框架**：Vitest 3.0 + happy-dom
- **轻量存储服务**：Node.js 24 原生 HTTP 服务（`server/index.mjs`，无额外运行时依赖）
- **部署与网关**：Docker Compose · Nginx 1.29（静态资源与 `/api/` 同源反向代理）· Caddy 2（自动 HTTPS / HTTP→HTTPS 重定向）

```text
Christmas Reverie/
├── src/
│   ├── app/             # 状态机、节日助手与主控制器 (AppController)
│   ├── audio/           # 内置八音盒与本地音频频谱分析
│   ├── effects/         # 粒子烟花 (FireworksSystem)、像素采样、流星雨与许愿池
│   ├── engine/          # WebGL 渲染引擎、中心/环绕视角切换、画质自适应
│   ├── interactions/    # 本地 MediaPipe 手势识别、防抖仲裁与键鼠输入
│   ├── memories/        # 3D 照片挂饰、图片处理、正反记忆卡与星图占位
│   ├── particles/       # 圣诞树/星云/散落粒子几何与 GLSL 着色器
│   ├── scenes/          # 主场景、装饰层、水晶球、魔法画笔与动态礼盒
│   ├── storage/         # 服务端照片/设置客户端、IndexedDB 与备份导出
│   ├── themes/          # 六套高定主题调色盘
│   ├── ui/              # HUD 面板、中英文词典与响应式样式
│   └── tests/           # Vitest 单元测试
├── server/              # 私人照片与设置持久化 Node HTTP API (index.mjs)
├── public/mediapipe/    # 本地打包的 MediaPipe WASM 与 hand_landmarker.task 模型
├── docs/assets/         # README 展示素材（赞赏二维码等）
├── compose.yaml         # 基础容器编排 (api + web)
├── compose.https.yaml   # Caddy 自动 HTTPS 覆盖配置
├── Caddyfile.example    # Caddy 域名与 TLS 反向代理配置示例
├── nginx.conf           # Nginx 静态资源、CSP 与 /api/ 反向代理配置
└── LICENSE              # MIT 开源协议
```

---

## 本地开发与测试

已验证开发环境：Node.js `v24.19.0`（兼容 Node.js 20 LTS / 22+）。

```bash
# 1. 安装依赖
npm ci

# 2. 启动开发服务器 (http://127.0.0.1:5173)
npm run dev

# 3. 运行类型检查、单元测试与生产构建
npm run typecheck
npm run test
npm run build
```

> 如需在本地开发时联调服务器端照片持久化 API，可运行 `node server/index.mjs`（默认监听 `3001` 端口，Vite 已通过 [vite.config.ts](./vite.config.ts) 代理 `/api`）。

---

## 生产容器部署

### 方式一：本地 / 仅 HTTP 部署（`compose.yaml`）

```bash
docker compose build
docker compose up -d
curl -fsS http://127.0.0.1:8080/healthz
```

### 方式二：域名 + 自动 HTTPS 部署（`compose.https.yaml` + `Caddyfile`）

> 现代浏览器（桌面 Chrome、安卓 Chrome、iOS Safari）仅在 **HTTPS（或 `localhost`）** 安全上下文下开放 `getUserMedia` 摄像头 API，因此推荐绑定已解析的域名并开启自动 HTTPS。

1. 将域名 DNS A 记录解析至服务器公网 IP，并放行服务器防火墙的 `80` 与 `443` 端口（TCP/UDP）。
2. 复制配置模板并替换其中的域名为您自己的域名：
   ```bash
   cp Caddyfile.example Caddyfile
   ```
3. 先构建前端产物，再启动 `api + web + caddy` 容器栈：

```bash
npm run build
docker compose -f compose.yaml -f compose.https.yaml up -d --build
docker compose -f compose.yaml -f compose.https.yaml ps
```

Caddy 会自动申请并续期 Let's Encrypt 证书；所有上传的照片、标题、祝福语与礼盒信件将持久化保存在宿主机的 `./data/memories` 目录中。

---

## 开源协议

本项目基于 **[MIT License](./LICENSE)** 开源，可自由使用、修改与分发，请在衍生作品中保留版权声明与许可文本；第三方组件及设计灵感声明详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

---

## 致谢与上游项目

衷心感谢以下上游项目提供的宝贵视觉灵感与工程基础：

- **Diamond Starlight Tree**（MIT License，Copyright © 2026 Mian & ShenYan）  
  项目地址：<https://github.com/Caleb-Freya/diamond-starlight-tree>  
  感谢其在星钻审美、圣诞树螺旋点亮、照片 360° 聚焦翻面卡片、银河底座音频律动及手势宽容度判定上的设计启发。
- **Galaxy Christmas Tree**（zwxll）  
  项目地址：<https://github.com/zwxll/galaxy-christmas-tree>  
  感谢其在树形与星云画廊连续粒子 morphing、环形照片轨道及文字/照片粒子烟花创意上的灵感启发。
- **christmas-tree**（fundbay）  
  项目地址：<https://github.com/fundbay/christmas-tree>  
  感谢其在基础握拳 / 张掌 / 捏合手势交互规范上的参考价值。
- **开源基础组件**：[Three.js](https://github.com/mrdoob/three.js)（MIT）、[Google MediaPipe](https://github.com/google-ai-edge/mediapipe)（Apache-2.0）、[Vite](https://github.com/vitejs/vite)（MIT）、[Vitest](https://github.com/vitest-dev/vitest)（MIT）、[Caddy](https://github.com/caddyserver/caddy)（Apache-2.0）、[Nginx](https://nginx.org/)。

---

## 赞赏支持

如果这个 3D 星愿世界为你和重要的人带来了冬夜里的浪漫与温暖，欢迎请作者喝杯热可可 ☕：

<p align="center">
  <img src="./docs/assets/wechat-sponsor.jpg" alt="微信赞赏码" width="260" />
</p>
