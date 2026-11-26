# open-ps

open-ps 是一个从零开始（greenfield）的浏览器修图工具：**界面与手感参照 Photoshop CS5，概念模型保持简单**——一个文档就是一组像素图层，只有一个前景色，核心卖点是基于 PatchMatch 的智能填充（内容识别填充）。简体中文界面，以静态 zip 包发布到 B 站 Toy。

> 当前状态：**Step 1–30 已落地，版本 `v1.0.0`**。可以打开图片、建立选区（矩形/椭圆、羽化、钢笔折线转选区）、绘画、仿制、加字（含字符面板）、自由变换（移动/缩放/旋转）、调整画布/图像大小、裁剪，以及在当前图层上做高斯模糊、锐化和基础色彩调整（亮度/对比度、色相/饱和度、去色、反相；Worker + 预览）。图层面板支持 16 种混合模式、真实像素缩略图、面板菜单与右键菜单、长列表多选与批量显隐/移动/删除；移动工具可开启「自动选择」在画布上点选图层，无像素选区时整层移动作用于多选，并可输入图层原点、开关内容边界吸附。剪贴板支持全选/拷贝/剪切/粘贴与 `Ctrl+J`。选择当前图层上的待修补区域后，可用「编辑 → 智能填充」（`Shift+F5` 或 `Shift+Backspace`）自动补出纹理并融合边缘，支持取消和一步撤销。正式包发布于 [B 站 Toy](https://www.bilibili.com/toy/open-ps/index.html)。**Step 17–18 已支持 PDF 栅格化打开，以及把合成结果导出为内嵌 JPEG 的单页扁平 PDF。Step 19 已支持文字字符面板。Step 25 已支持分层工程 `.ops` 读写，以及刷新后从 IndexedDB 恢复未保存草稿。Step 26 已支持安全向下合并与「盖印可见图层」。Step 27 已支持图层缩略图与面板/右键菜单。Step 28 已支持移动工具自动选择。Step 29 已支持图层多选与长列表。Step 30 已支持精确移动（位置输入、吸附开关与参考线）。**

**下一阶段继续图层工作流（Wave 3，Step 31）**：基础图层锁定。 [查看开发路线与验收标准](docs/ROADMAP.md#wave-3-图层工作流step-2631)

在图层面板中，可用 `Tab` 聚焦当前图层，按上下方向键选层，按 `Shift` 扩展选区。拖排时按 `Esc` 可取消。

## 开发

项目以 Node 24.22.2 为开发和 CI 基准。使用 nvm 时，运行 `nvm install` 和 `nvm use` 读取 `.nvmrc`。

```bash
npm ci
npm run dev        # 开发服务器
npm run lint       # ESLint（含源码有效行数）+ Prettier 检查
npm run typecheck  # vue-tsc
npm test           # Vitest 单元与组件测试
npm run test:coverage # 生成 coverage/index.html 和 coverage/lcov.info
npm run build      # 产物输出到 dist/（相对路径，可部署在任意子路径）
npm run pack       # 构建并打包为 release/open-ps-<version>.zip
```

发布验收需要 PATH 中的 `unzip` 和 Playwright 浏览器。首次运行先安装浏览器，Linux 上可加 `--with-deps` 安装系统依赖。

```bash
npx playwright install --only-shell chromium firefox webkit
npm run e2e        # 重新打包，校验并解压 ZIP，Chromium/Firefox 全量端到端 + WebKit 冒烟
```

CI 上传覆盖率报告和通过验收的 ZIP。浏览器测试失败时，可在 Playwright HTML 报告中查看 trace。

![Step 2 外壳截图](docs/screenshots/step2-shell.png)

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/PRODUCT.md](docs/PRODUCT.md) | 产品目标与非目标、菜单与工具清单、快捷键、UX 约束、分阶段 MVP、Toy 打包 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 技术选型（Vue 3 + Vite + TypeScript + Pinia，Canvas 2D + Web Workers）、目录结构、文档/图层/选区/历史模型、渲染、Worker 边界、测试与构建 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 已完成的 Wave 1–2、Wave 3 图层工作流开发顺序与验收标准、后续候选。 |
| [docs/archive/ROADMAP_V1.md](docs/archive/ROADMAP_V1.md) | Wave 1（Step 1–19）历史分步执行记录归档。 |
| [docs/archive/WAVE2_PLAN.md](docs/archive/WAVE2_PLAN.md) | Wave 2（Step 20–25）设计方案与拍板记录归档。 |

## 一览

- 菜单：文件、编辑、图像、图层、选择、特效
- 工具：移动 V、选择 M、魔棒 W、裁剪 C、画笔 B、吸管 I、钢笔 P、仿制 S、填充 G、文字 T
- 技术：Vue 3 · Vite · TypeScript · Pinia · Canvas 2D · OffscreenCanvas · Web Workers（不使用 UI 组件库，外壳自绘）

## 说明

open-ps 是独立的全新实现，不包含 BitMappery 的代码，也不使用 Adobe 的图标或素材；"Photoshop CS5"只用作交互参照。
