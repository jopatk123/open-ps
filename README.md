# open-ps

open-ps 是一个简体中文浏览器修图工具，采用轻量的像素图层模型和 CS5 风格的交互，支持基于 PatchMatch 的智能填充。项目以静态 ZIP 包部署，历史首发页面见 [B 站 Toy](https://www.bilibili.com/toy/open-ps/index.html)。

仓库已完成 Step 1–44。空白工作区可直接粘贴截图。框选后点击「填充到新图层」，按住看原图，或重新生成。通过「编辑 → 复制合成图片」可直接粘贴到其他应用，浏览器限制写入时提供应用内粘贴。按 `?` 查看快捷键。

多图层文档导出合成图片后仍保留未保存标记。若要下次继续编辑，请选择「文件 → 保存工程…」下载 `.ops`。

可在浏览器中选区修图、绘画、仿制、加字、变换和调色，支持 PDF 栅格化打开与扁平导出、`.ops` 分层保存及本地草稿恢复。画布大小与图像大小可用像素、厘米或毫米输入，可设置文档分辨率并一键设为 A4 纸大小；分辨率随工程保存，并写入 PNG / JPEG / PDF 导出结果。图层面板支持真实缩略图、多选、混合、合并、锁定、单层级图层组和图层蒙版，移动工具支持画布点选、坐标输入、内容边界吸附、整组平移，以及拖到另一文档标签即可松手复制图层、组或选区，也可顺势拖入画布精确放置。

按 `T` 在画布上点击或拖选已有文字，按住 `Shift` 单击可在同一位置另建文字。双击图层的 T 缩略图可重新编辑。在「字符 → 文字效果」里调整描边、投影和圆角背景，或直接套用封面、字幕等预设。按 `Ctrl/⌘ + Enter` 提交，按 `Esc` 取消。保存为 `.ops` 后仍可修改文字和效果。

后续候选见 [路线图](docs/ROADMAP.md#后续候选未排期)。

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

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/PRODUCT.md](docs/PRODUCT.md) | 产品目标与非目标、菜单与工具清单、快捷键、UX 约束、分阶段 MVP、Toy 打包 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 技术选型（Vue 3 + Vite + TypeScript + Pinia，Canvas 2D + Web Workers）、目录结构、文档/图层/选区/历史模型、渲染、Worker 边界、测试与构建 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 已完成里程碑与后续候选 |
| [docs/archive/ROADMAP_V1.md](docs/archive/ROADMAP_V1.md) | Wave 1（Step 1–19）历史分步执行记录归档 |
| [docs/archive/WAVE2_PLAN.md](docs/archive/WAVE2_PLAN.md) | Wave 2（Step 20–25）设计与决策归档 |
| [docs/archive/WAVE3_LAYER_WORKFLOW.md](docs/archive/WAVE3_LAYER_WORKFLOW.md) | Wave 3（Step 26–31）交付与验收归档 |
| [docs/archive/WAVE4_GROUPS_MASKS.md](docs/archive/WAVE4_GROUPS_MASKS.md) | Wave 4（Step 32–33）图层组与蒙版交付归档 |

## 一览

- 菜单：文件、编辑、图像、图层、选择、特效
- 剪贴板建档：文件菜单可直接从剪贴板新建，也可在「新建」对话框中选「剪贴板」，查看图像尺寸后确认。
- 画笔：无选区时右键打开笔刷预设、压感和图片笔尖。Shift 点击连线，数字键调整不透明度，Shift + 数字键调整流量。
- 有选区时按 Q 或点击选项栏「遮罩预览」切换红色遮罩。红色越深，选中程度越低。该显示设置仅对当前文档生效，不影响导出。
- 套索 L 支持自由拖画和多边形逐点选择。多边形按 Enter、双击末点或点击起点闭合，Backspace 撤点，Esc 取消。首点按 Shift 加选、Alt 减选、Shift + Alt 取交集。
- 魔棒 W 单击取色，按住左右拖动预览容差，松手确认，Esc 取消。默认消除锯齿，可扩展 0–10 px，勾选所有图层可直接按画布合成结果取样。
- 选框 M 支持固定比例、固定像素尺寸（按左上角定位）和宽高交换。拖动已有选区可移动轮廓，按住 Shift 锁定轴向，方向键微移 1 px，Shift + 方向键移动 10 px，Esc 放弃拖动。
- 工具：移动 V、选择 M、套索 L、魔棒 W、裁剪 C、画笔 B、橡皮擦 E、吸管 I、钢笔 P、仿制 S、油漆桶 G、文字 T
- 技术：Vue 3 · Vite · TypeScript · Pinia · Canvas 2D · OffscreenCanvas · Web Workers（不使用 UI 组件库，外壳自绘）

## 说明

open-ps 是独立的全新实现，不包含 BitMappery 的代码，也不使用 Adobe 的图标或素材；"Photoshop CS5"只用作交互参照。
