# open-ps 路线图（ROADMAP）

> 2026-11-27 仓库基线为 Wave 1–4（Step 1–33）与 Step 34 已实现，含图层组、图层蒙版与文档分辨率。
> 产品范围见 [PRODUCT.md](./PRODUCT.md)，技术架构见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

## 原则

- **小步走**：每个 Step 一个（或少数几个）PR，可独立评审、可运行、不破坏上一步。
- 每个 Step 写明 **目标 / 范围 / 不做 / 验收标准**。超出范围的想法记到「后续候选」，不要顺手做。
- 每个 PR 都必须通过 `lint`、`typecheck`、`test`、`build`、`e2e`、`pack`。
- 产品或架构有变化时，先改 `PRODUCT.md` / `ARCHITECTURE.md`，再改代码。

## 已完成里程碑

| 阶段 | 交付 | 归档 |
| --- | --- | --- |
| Wave 1（Step 1–19） | 编辑器外壳、栅格编辑、智能填充、Toy 首发、PDF 进出、文字字符面板 | [分步执行记录](./archive/ROADMAP_V1.md) |
| Wave 2（Step 20–25） | 工作区拆分、剪贴板、16 种混合模式、椭圆与羽化选区、色彩调整、`.ops` 与本地草稿 | [设计与决策记录](./archive/WAVE2_PLAN.md) |
| Wave 3（Step 26–31） | 安全合并与盖印、缩略图及菜单、画布点选、多选、精确移动和锁定 | [交付与验收记录](./archive/WAVE3_LAYER_WORKFLOW.md) |
| Wave 4（Step 32–33） | 单层级图层组、从选区创建的图层蒙版 | [交付与验收记录](./archive/WAVE4_GROUPS_MASKS.md) |
| Step 34 | 文档分辨率；画布大小与图像大小支持厘米/毫米、锁定长宽比、重新采样开关与「设为 A4 纸大小」；分辨率写入工程与 PNG/JPEG/PDF 导出 | 规格见 [PRODUCT §6.1 图像](./PRODUCT.md#图像) |

现行能力见 [产品规格](./PRODUCT.md)，模型与兼容策略见 [架构设计](./ARCHITECTURE.md)。下一步从「后续候选」中单独立项，不要把候选项顺手做进无关 PR。

## 后续候选（未排期）

- 完整贝塞尔钢笔、路径面板、描边路径。
- 完整自由变换：斜切、扭曲、透视、变形、数值输入。
- 基础图层样式（投影/描边）。
- 历史记录面板、`Ctrl+F` 重复上次特效。
