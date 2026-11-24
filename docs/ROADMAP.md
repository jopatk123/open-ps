# open-ps 路线图（ROADMAP）

> 状态：**Wave 1（Step 1–19）与 Wave 2（Step 20–25）均已落地**（`v1.0.0` 已发布 B 站 Toy，后续能力在同一作品更新）。
> Wave 1 分步记录：[archive/ROADMAP_V1.md](./archive/ROADMAP_V1.md) · Wave 2 设计与拍板：[archive/WAVE2_PLAN.md](./archive/WAVE2_PLAN.md)
> 产品范围见 [PRODUCT.md](./PRODUCT.md)，技术架构见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

## 原则

- **小步走**：每个 Step 一个（或少数几个）PR，可独立评审、可运行、不破坏上一步。
- 每个 Step 写明 **目标 / 范围 / 不做 / 验收标准**。超出范围的想法记到「后续候选」，不要顺手做。
- 每个 PR 都必须通过 `lint`、`typecheck`、`test`、`build`、`e2e`、`pack`。
- 产品或架构有变化时，先改 `PRODUCT.md` / `ARCHITECTURE.md`，再改代码。

---

## 已完成里程碑

### Wave 1：Step 1–19

> 详细分步范围与验收记录见归档：[archive/ROADMAP_V1.md](./archive/ROADMAP_V1.md)。

| 里程碑 | 覆盖步骤 | 核心交付 | 状态 |
| --- | --- | --- | --- |
| **M0–M1 基础外壳与看图** | Step 1–5 | 规划文档、CS5 自绘外壳、文档/历史模型、视口/合成渲染、栅格打开与导出、Toy 试打包 | 已落地 |
| **M2–M3 核心编辑与智能填充** | Step 6–10 | 选区核心与蚂蚁线、多尺度 PatchMatch 智能填充（CAF）、移动/画笔/吸管/拾色器、魔棒/油漆桶、图层合并/画布与图像大小/裁剪 | 已落地 |
| **M4–M5 功能齐全与 v1.0 上线** | Step 11–16 | 高斯模糊/锐化 Worker、文字图层与栅格化、仿制图章、自由变换 v1、钢笔折线 v1、打磨与 `v1.0.0` 上线 [B 站 Toy](https://www.bilibili.com/toy/open-ps/index.html) | 已落地 |
| **M6–M7 格式与排版增强** | Step 17–19 | PDF 栅格化打开（按需加载 PDF.js）、扁平单页 PDF 导出、CS5 风格文字「字符」面板与排版引擎升级 | 已落地 |

### Wave 2：Step 20–25

> 详细技术设计、边界处理与拍板记录见归档：[archive/WAVE2_PLAN.md](./archive/WAVE2_PLAN.md)。

| Step | 名称 | 核心产出 | 里程碑 | 状态 |
| --- | --- | --- | --- | --- |
| 20 | 架构减负：拆解 `workspace.ts` | 外提图层/生命周期/画布会话模块，控制单文件 ≤ 600 行，零行为回归 | M8 底座 | 已落地 |
| 21 | 剪贴板与高频快捷工作流 | `Ctrl+A` 全选、`Ctrl+C/X/V`（含系统剪贴板图片粘贴）、`Ctrl+J` 选区拷贝图层、`Tab` 隐藏面板 | M8 生产力 | 已落地 |
| 22 | 图层混合模式（Blend Modes） | 激活图层面板「正常 ▼」，支持 16 种 CS5 常用混合模式，硬件/软件双路径一致 | M8 生产力 | 已落地 |
| 23 | 选区增强：椭圆选框 + 羽化 | 选择工具矩形/椭圆切换、羽化（0–250px）、激活 `Selection` 0..255 灰度 mask 与全工具适配 | M9 修图闭环 | 已落地 |
| 24 | 基础色彩调整 | 亮度/对比度、色相/饱和度、去色、反相；复用滤镜 Worker 与可视区实时预览 | M9 修图闭环 | 已落地 |
| 25 | 分层工程（`.ops`）与本地草稿 | 无损分层 `.ops`（ZIP + manifest + PNG）读写，完整保留文字与混合模式；可选 IndexedDB 恢复 | M10 持久化 | 已落地 |

---

## 下一波候选（Wave 3，未排期）

以下条目尚未拍板，不进入实施。若启动 Wave 3，先在本文件拆成 Step，并同步更新 `PRODUCT.md` / `ARCHITECTURE.md`。

- 完整贝塞尔钢笔、路径面板、描边路径。
- 完整自由变换：斜切、扭曲、透视、变形、数值输入。
- 魔棒/仿制「对所有图层取样」、选区固定比例/固定大小。
- 图层蒙版、图层组、图层锁定、基础图层样式（投影/描边）。
- 历史记录面板、`Ctrl+F` 重复上次特效。
- 关闭标签的键盘方式（如 `Alt+Ctrl+W`）。
- 性能瓶颈出现后再考虑：`Compositor` 局部换 WebGL、热点算法换 WASM。
