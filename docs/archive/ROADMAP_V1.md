# open-ps v1.0 / v1.1 路线图归档（Step 1–19）

> 归档说明：本文档为 `open-ps` 从零启动至 `v1.0.0`（Toy 正式上线）及 `v1.1`（PDF 进出、文字字符面板）阶段的历史执行记录。Step 1–19 已全部落地。后续阶段见 [WAVE2_PLAN.md](./WAVE2_PLAN.md)、[WAVE3_LAYER_WORKFLOW.md](./WAVE3_LAYER_WORKFLOW.md)、[WAVE4_GROUPS_MASKS.md](./WAVE4_GROUPS_MASKS.md)。

## 总览

| Step | 名称                             | 产出                                    | 里程碑          |
| ---- | -------------------------------- | --------------------------------------- | --------------- |
| 1    | 规划文档                         | `docs/*.md`、README                     | —               |
| 2    | CS5 空壳 UI                      | 只有界面，没有功能                      | M0 外壳         |
| 3    | 文档模型 + 历史记录              | 新建文档、图层面板接真数据、撤销/重做   |                 |
| 4    | 视口与渲染                       | 画布显示、CS5 平移缩放                  |                 |
| 5    | 打开与导出 + 首次 Toy 试打包     | 能当看图/转格式工具用                   | M1 可用的查看器 |
| 6    | 选区核心 + 选择工具 M + 选择菜单 | 矩形选区、蚂蚁线、反选、扩展/缩小       |                 |
| 7    | 智能填充                         | 编辑 › 智能填充                         | M2 核心卖点     |
| 8    | 移动 V、画笔 B、吸管 I、拾色器   | 基础绘画                                |                 |
| 9    | 魔棒 W、填充 G                   | 颜色选区与油漆桶                        |                 |
| 10   | 图层菜单补全 + 图像菜单 + 裁剪 C | 合并、复制到…、画布大小、图像大小、裁剪 | M3 基础编辑完整 |
| 11   | 特效：高斯模糊、锐化             | 滤镜 Worker                             |                 |
| 12   | 文字 T + 栅格化                  | 文字图层                                |                 |
| 13   | 仿制 S                           | 仿制图章                                |                 |
| 14   | 自由变换 v1                      | 移动 + 缩放 + 旋转                      |                 |
| 15   | 钢笔 v1                          | 直线路径 → 选区                         | M4 功能清单齐全 |
| 16   | 打磨与 Toy 发布 v1.0             | 性能、文案、兼容性、发布 zip            | M5 v1.0         |
| 17   | PDF 栅格化打开                   | 打开/拖放 PDF → 导入对话框 → 像素文档   | M6 v1.x 格式    |
| 18   | 导出扁平 PDF                     | 合成 JPEG 包进单页 PDF                  | M6 v1.x 格式    |
| 19   | 文字字符面板                     | CS5 风格字符面板 + 排版属性扩展         | M7 v1.x 排版    |

---

## Step 1 — 规划文档（已落地）

- **目标**：确定产品范围、架构边界、实施顺序。
- **范围**：`docs/PRODUCT.md`、`docs/ARCHITECTURE.md`、`docs/ROADMAP.md`，更新 `README.md`。
- **验收**：三份文档与 owner 的菜单/工具清单逐项一致。

## Step 2 — CS5 空壳 UI（已落地）

- **目标**：搭出项目脚手架（Vite + Vue 3 + TypeScript strict + Pinia + ESLint + Prettier + Vitest + Playwright + `scripts/pack.mjs`）和贴近 Photoshop CS5 的静态外壳（菜单栏、选项栏、单列 10 工具栏、标签页、灰色粘贴板、图层面板、状态栏、CS5 风格对话框）。
- **验收**：布局与 CS5 接近；6 个菜单逐字与 `PRODUCT.md` 一致；`lint` / `typecheck` / `test` / `build` / `pack` 全绿。

![Step 2 外壳截图](./screenshots/step2-shell.png)

## Step 3 — 文档模型 + 历史记录（已落地）

- **范围**：`Layer`、`Surface`、`Document`、`History`、`Command` 及图层增删/重排/属性命令；workspace store 持有 `markRaw` 文档并发布摘要；ESLint 依赖方向规则落地。

## Step 4 — 视口与渲染（已落地）

- **范围**：`Viewport`、`Compositor`（合成缓存 + 脏矩形）、`ViewRenderer`、overlay canvas；棋盘格、DPR 处理、CS5 平移缩放档位与细粒度连续缩放。

## Step 5 — 打开与导出 + 首次 Toy 试打包（已落地）

- **范围**：`src/export/`（`importImage` / `encode` / `download`）；EXIF 方向修正；导出格式 PNG/JPEG/WebP 与 iframe 降级；核对 Toy 入口 1MiB 等硬限制并写入 CI。

## Step 6 — 选区核心 + 选择工具 M + 选择菜单（已落地）

- **范围**：不可变 `Selection`、`SetSelectionCommand`、`ToolManager`、临时抓手、矩形选框四模式、蚂蚁线、取消选择/反选/扩展缩小、`Delete` 清除、`Alt+Backspace` 填充、`PixelPatchCommand`。

## Step 7 — 智能填充（CAF，已落地）

- **范围**：当前图层取样，Worker 内多尺度 PatchMatch + 泊松边缘融合 + 高置信度纹理块复用；支持「编辑 › 智能填充」（`Shift+F5` / `Shift+Backspace`）、可取消进度面板与一步撤销。

## Step 8 — 移动 V、画笔 B、吸管 I、拾色器（已落地）

- **范围**：移动工具（图层偏移、选区抬起、画布边缘吸附、方向键微移）、画笔（盖印、笔触覆盖度缓冲、硬度/不透明度、选区裁剪、`[` `]`、`Alt` 临时吸管）、吸管、CS5 风格拾色器。

## Step 9 — 魔棒 W、填充 G（已落地）

- **范围**：扫描线洪水填充（连续/不连续、容差），大图走 Worker；魔棒四选区模式；油漆桶前景色填充受选区限制。

## Step 10 — 图层菜单补全 + 图像菜单 + 裁剪 C（已落地）

- **范围**：向下合并、合并所有图层、复制图层到…、画布大小…、图像大小…（三种重采样与分步减半）、裁剪工具。

## Step 11 — 特效：高斯模糊、锐化（已落地）

- **范围**：`filters.worker.ts`（三次盒式高斯模糊 + USM 锐化、预乘 alpha）、带防抖可视区预览的对话框、选区限制、进度与取消。

## Step 12 — 文字 T + 栅格化（已落地）

- **范围**：文字工具（`<textarea>` 编辑、再编辑、中文 IME 兼容）、文字图层缩略图 "T"、像素操作前 `requireRasterized` 确认、`图层 › 栅格化`。

## Step 13 — 仿制 S（已落地）

- **范围**：`Alt+点击` 取样、对齐/非对齐、复用画笔盖印框架、取样快照避免反馈。

## Step 14 — 自由变换 v1（已落地）

- **范围**：`Alt+Ctrl+T` 变换框 8 手柄 + 旋转、`Shift` 等比/15°、`Alt` 中心缩放、选区抬起与高质量重采样提交。

## Step 15 — 钢笔 v1（已落地）

- **范围**：直线锚点、闭合、`Backspace` 删点、`Enter`/`Ctrl+Enter` 转选区（支持修饰键合并选区）、预留贝塞尔控制柄字段。

## Step 16 — 打磨与 Toy 发布 v1.0（已落地）

- **产出**：版本号 `1.0.0`，发布 zip `release/open-ps-1.0.0.zip`，上线 [B 站 Toy](https://www.bilibili.com/toy/open-ps/index.html)。补齐源码有效行数 ESLint 检查、文案集中校验、Chromium/Firefox 全量 + WebKit 冒烟 e2e。

## Step 17 — PDF 栅格化打开（已落地）

- **产出**：按需动态加载 `pdfjs-dist`（不进首屏与入口 1MiB），「导入 PDF」对话框选页/全部页与 72/150/300/自定义 PPI 栅格化，支持取消与加密/损坏错误提示。

## Step 18 — 导出扁平 PDF（已落地）

- **产出**：自写 `encodePdf.ts` 将铺白 JPEG 包进单页 PDF 1.4，支持品质滑杆与 iframe 下载降级。

## Step 19 — 文字字符面板（已落地）

- **产出**：扩展 `TextSource` 与 `renderText.ts`（自研逐字形 `tracking` 兼容 Safari 16.4+、自动/手动行距、水平/垂直缩放、仿粗斜体、全大写、自绘下划线/删除线、动态 padding）；右侧 `PanelDock` 顶部停靠 `CharacterPanel.vue`（切到文字工具自动展开）；抽离 `textStyleSession.ts` / `textStyleActions.ts` 实现三态同步与 scrubby 单步历史合并；扩充系统英文字体栈。
