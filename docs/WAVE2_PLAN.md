# open-ps 下一波（Wave 2 / v1.2）设计方案与实施技术路线

> 状态：**Step 20–21 已落地**；Step 22–25 待按序实施。
> 原则：在坚持 **CS5 手感、单一像素图层模型、零后端纯静态发布、单文件有效行数可控** 的前提下，优先补齐真实修图工作流中体感最强的核心缺口。
> 每个 Step 实施前先同步更新 [PRODUCT.md](./PRODUCT.md) 与 [ARCHITECTURE.md](./ARCHITECTURE.md) 对应章节，再落代码。

---

## 1. 现状诊断与为什么做这一波

截至 Step 19（`v1.0.0` 已上线 B 站 Toy，并完成 PDF 进出与文字字符面板），`open-ps` 已具备完整的看图、选区、智能填充、绘画、仿制、自由变换、钢笔折线、文字排版与多格式导出能力。结合用户高频修图闭环与代码库现状，当前存在**五个核心缺口 + 一个架构警戒项**：

1. **高频工作流断档（剪贴板与快捷操作）**：浏览器里修图最常见动作是「截图 / 复制网页图片 → `Ctrl+V` 贴入画布」或「框选主体 → `Ctrl+C` / `Ctrl+V` / `Ctrl+J` 拷贝到新图层」以及 `Ctrl+A` 全选；当前全部缺失。
2. **合成能力缺失（图层混合模式）**：图层面板顶部一直挂着禁用的「正常 ▼」下拉框。缺少正片叠底、滤色、叠加、柔光等基础混合模式，无法完成贴纸去白底、光影叠加、纹理混合等常见操作。
3. **调色能力空白（图像色彩调整）**：目前「图像」菜单只有尺寸调整，缺少基础调色（亮度/对比度、色相/饱和度、去色/反相）。日常「去杂物 → 调色 → 裁图 → 加字 → 导出」链路缺了一环。
4. **选区形态单一（椭圆选框 + 羽化）**：选择工具仅有硬边矩形，抠圆形头像、局部柔边模糊/调色/填充体验受限；而底层 `Selection.mask` 设计之初就预留了 `0..255` 灰度值，当前尚未激活。
5. **长会话风险（分层工程保存与恢复）**：多图层 + 可编辑文字图层一旦导出为 PNG/JPEG 就无法再编辑文字与图层结构，刷新页面即丢失。
6. **架构警戒项（单文件体量）**：`src/app/stores/workspace.ts` 当前已达 **1,068 行**（逼近 `AGENTS.md` / ESLint 1,000 有效行警告与 1,200 行报错红线）。若直接叠加 Wave 2 新能力，必然触发体量超标并导致维护困难。

---

## 2. Wave 2 范围规划与取舍

| Step | 模块 | 核心产出 | 优先级 | 预估复杂度 |
| --- | --- | --- | --- | --- |
| **Step 20** | **架构减负：拆解 `workspace.ts`** | 将 `workspace.ts` 拆分为薄 store + 领域动作模块，控制在 ≤ 600 行，无功能回归（已落地） | **P0（前置底座）** | 低 |
| **Step 21** | **剪贴板与高频快捷键工作流** | `Ctrl+A` 全选、`Ctrl+C` / `Ctrl+X` / `Ctrl+V`（含系统剪贴板图片粘贴）、`Ctrl+J` 选区拷贝图层、`Tab` 隐藏面板（已落地） | **P0（体感最强）** | 中 |
| **Step 22** | **图层混合模式（Blend Modes）** | 激活图层面板「正常 ▼」下拉框，支持 16 种 CS5 常用混合模式，实时合成、合并、导出全链路一致 | **P0（低成本高收益）** | 低–中 |
| **Step 23** | **选区增强：椭圆选框 + 羽化** | 选择工具选项栏增加矩形/椭圆切换、羽化（0–250px）；升级 `Selection` 灰度 mask 运算与蚂蚁线等值轮廓 | **P1** | 中 |
| **Step 24** | **基础色彩调整** | `图像 › 调整`（或平铺项）：亮度/对比度、色相/饱和度、反相、去色；复用滤镜 Worker 与可视区实时预览 | **P1** | 中 |
| **Step 25** | **分层工程文件（`.ops`）与本地草稿** | 导出/打开 `.ops`（自写无压缩/Deflate ZIP：manifest JSON + PNG 图层，完整保留文字图层与混合模式）；可选 IndexedDB 自动保存 | **P2（按需拍板）** | 中–高 |

### 本波明确不做（延后至 Wave 3）

- 图层蒙版、图层组、图层样式（投影/描边/外发光）、调整图层（非破坏性调色）——会显著改变单一图层心智模型，留待 Wave 3 整体评估。
- 完整贝塞尔钢笔与路径面板、自由变换透视/扭曲/变形、历史记录面板。
- WebGL / WASM 渲染管线重写（当前 Canvas 2D 在 4000×3000 仍流畅，无性能瓶颈前不提前引入复杂度）。
- PSD 解析/写入（规范庞杂、包体大，优先用可控的 `.ops` 工程格式解决分层保存问题）。

---

## 3. 各步骤详细技术设计

### Step 20 — 架构减负：拆解 `workspace.ts`

- **问题**：`src/app/stores/workspace.ts`（1,068 行）同时承担了文档生命周期、图层 CRUD、导出/打开、工具会话、选区、滤镜、文字样式转发等职责。
- **方案**：参照已落地的 `textStyleActions.ts` / `selectionActions.ts` 模式，按职责外提为纯协调模块（不引入循环依赖，保持 `ui → app → document`）：
  - `src/app/layerActions.ts`：新建、复制、复制到文档、删除、重排、显隐、不透明度手势、合并、栅格化。
  - `src/app/documentLifecycle.ts`：新建与打开文档、关闭与切换、文档事件订阅与摘要更新、导出与保存状态、画布与图像大小。
  - `src/app/canvasSession.ts`：视口/指针/工具上下文与自由变换会话（否则薄入口仍会超过 600 行）。
  - `src/app/workspaceHost.ts`：store 与协调模块共用的宿主形状。
  - `src/app/stores/workspace.ts`：保留响应式状态、核心 getter 及 action 入口，目标降至 **≤ 600 行**。
- **验收**：零行为变更，`lint` / `typecheck` / `test` / `e2e` 全绿。

---

### Step 21 — 剪贴板与高频快捷键工作流

#### 3.1 功能清单
- **全选（`Ctrl+A`）**：在「选择」菜单增加「全选」，选中整张画布矩形，一步撤销。
- **通过拷贝的图层（`Ctrl+J` 增强）**：
  - 无选区：保持现行为（复制整层）。
  - 有选区：仅提取当前图层选区内像素（按 mask 权重），在当前图层上方新建图层并保持原坐标偏移，命名为 `<原名> 副本`；若选区内无有效像素则提示。
- **拷贝 / 剪切 / 粘贴（`Ctrl+C` / `Ctrl+X` / `Ctrl+V`）**：
  - 「编辑」菜单增加「拷贝」「剪切」「粘贴」。
  - **内部剪贴板**（内存快照，零权限弹窗、跨文档可用）：拷贝/剪切当前图层选区内像素（无选区则拷贝整层），记录像素与源位置；剪切额外清除源区域（文字图层需先确认栅格化）。
  - **系统剪贴板互通**：
    - `Ctrl+C` 时同步尝试写入 `navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])`（静默容错，受 iframe 权限策略限制时不阻断内部剪贴板）。
    - `Ctrl+V` 时监听原生 `paste` 事件优先读取 `event.clipboardData.items` 中的 `image/*`（**无需弹窗授权，iframe 下体验最稳定**）；若系统剪贴板无新图，则粘贴内部剪贴板像素为新图层（居于当前画布视口中心，或在同文档内保持原位）。
    - 当无打开文档且系统剪贴板有图片时，`Ctrl+V` 可直接按图片尺寸新建文档并粘贴！
- **隐藏面板（`Tab`）**：非输入框、非文字编辑态下按 `Tab` 切换隐藏/显示工具栏、选项栏与右侧面板坞（CS5 经典看图/专注修图手感）。

#### 3.2 技术要点与边界
- `src/app/clipboard.ts`：封装内部剪贴板（含内存上限保护，超出时仅保留最新一份）、原生 `paste` 事件解析、以及 `PixelBlock ↔ Blob` 转换。
- 复用 `document/ops/floatPixels.ts` 中的选区像素提取逻辑，避免重复写像素裁剪代码。
- 严格遵守键盘分发规则：焦点在 `<input>` / `<textarea>` 或文字编辑态时，`Ctrl+A/C/X/V` 与 `Tab` 完全交还浏览器原生编辑，不劫持。

---

### Step 22 — 图层混合模式（Blend Modes）

#### 3.1 模型与支持列表
在 `src/document/Layer.ts` 新增可选字段 `blendMode?: BlendMode`（缺省为 `'normal'`），并纳入 `SetLayerPropsCommand` 支持一步撤销与图层复制保留。

精选 CS5 最常用的 **16 种**（与 Canvas 2D `GlobalCompositeOperation` 一一对应，按 PS 经典分组加分隔线）：

| 分组 | 模式（中文 / Canvas 2D 值） |
| --- | --- |
| 基础 | 正常 (`source-over`) |
| 变暗组 | 变暗 (`darken`)、正片叠底 (`multiply`)、颜色加深 (`color-burn`) |
| 变亮组 | 变亮 (`lighten`)、滤色 (`screen`)、颜色减淡 (`color-dodge`) |
| 对比组 | 叠加 (`overlay`)、柔光 (`soft-light`)、强光 (`hard-light`) |
| 比较组 | 差值 (`difference`)、排除 (`exclusion`) |
| 颜色组 | 色相 (`hue`)、饱和度 (`saturation`)、颜色 (`color`)、明度 (`luminosity`) |

#### 3.2 双路径渲染一致性（关键技术细节）
- **浏览器路径**（`OffscreenCanvas` / `HTMLCanvasElement`）：`compositeLayers.ts` 中 `drawLayer` / `blendBlock` 在 `ctx.save()` 后设置 `ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode)`。
- **软件路径**（Node 单元测试使用的 `SoftwareCanvas`）：新建纯函数模块 `src/document/ops/blendModes.ts`，实现 W3C Compositing and Blending Level 1 标准的分离/非分离混合公式，替换 `compositeLayers.ts` 中 `blendImageData` 的硬编码 `source-over`。
- **自动覆盖全链路**：由于视口渲染、导出（PNG/JPEG/WebP/PDF）、向下合并、合并所有图层全部复用 `compositeLayers`，实现该模块后全链路天然一致。
- **边界**：当底层为透明像素时，混合模式按 W3C 标准自动回退为源色（避免透明底上正片叠底变黑）；带 `LivePaint`（画笔/仿制/自由变换预览）时，笔触先合入当前层缓冲，再以当前层的 `blendMode` 与 `opacity` 混合到下层，确保所见即所得。

#### 3.3 UI 交互
- 激活 `LayersPanel.vue` 顶部的混合模式下拉框（移除 `disabled`），按 PS 分组渲染分隔线。
- 切换混合模式立即生效并入单步 `SetLayerPropsCommand` 历史；切换图层时同步回显。

---

### Step 23 — 选区增强：椭圆选框 + 羽化

#### 3.1 选区模型灰度升级（`src/document/Selection.ts`）
激活 `ARCHITECTURE.md §4.3` 预留的 `0..255` 灰度 mask 语义：
- 新增 `Selection.fromEllipse(docW, docH, rect)`：按像素中心到椭圆方程距离做 4×4 超采样抗锯齿（或解析抗锯齿），生成平滑边缘 mask。
- 新增 `featherMask(mask, width, height, radiusPx)`：复用 `filters/gaussianBlur.ts` 的单通道三次盒式近似（大图 > 400 万像素走 `filters.worker.ts`），把选区边界柔和化。
- 升级 `Selection` 运算以正确支持 `0..255` 灰度值：
  - `add`：`Math.min(255, av + bv)`
  - `subtract`：`Math.max(0, av - bv)`
  - `intersect`：`Math.round((av * bv) / 255)`
  - `invert`：`255 - v`
  - `isRectangular`：仅当包围盒内所有像素均为 `255` 时为 `true`。
- 蚂蚁线轮廓（`canvas/overlays/marchingAnts.ts`）：按 PS 规则以 `mask[i] >= 128` 提取边界线段；若选区非空但所有像素 `< 128`（极小选区加大羽化），提示「没有任何像素超过 50% 选择，选区边将不可见」但仍保留选区生效。

#### 3.2 下游工具与操作适配（全面核查清单）
- **清除（`Delete`）**：按 `alpha' = alpha * (1 - mask / 255)` 衰减透明度，而非硬清 0。
- **前景色填充（`Alt+Backspace`）& 油漆桶（`G`）**：覆盖度乘以 `mask / 255`。
- **画笔（`B`）& 仿制（`S`）**：`CoverageMap` 裁剪时按 `Math.round((cov * mask) / 255)` 叠加。
- **滤镜（高斯模糊/锐化）& 色彩调整**：主线程混合回图层时按 `t = mask / 255` 在原像素与结果像素间线性插值（预乘 alpha）。
- **移动选区像素 / 自由变换 / 拷贝**：抬起像素的 alpha 乘以 `mask / 255`，原位按 `1 - mask / 255` 减淡。
- **智能填充（CAF）**：PatchMatch 内部仍按二值阈值（`>= 128`）判定洞区，回写主线程时按灰度 `mask / 255` 混合，边缘更自然。

#### 3.3 UI 交互
- `OptionsBar.vue`（选择工具 `M`）：在选区模式四按钮右侧增加「形状：矩形 / 椭圆」双图标切换按钮 + 「羽化（0–250 px）」数值输入（复用 `NumberField`）。
- 「选择」菜单增加「羽化…」（`Shift+F6`），可对已有选区（含魔棒、钢笔创建的选区）事后施加羽化。

---

### Step 24 — 基础色彩调整

#### 3.1 菜单与功能范围
为严格遵循「仅 6 个顶级菜单」原则，在现有 **「图像」** 菜单下加一条分隔线，**平铺**以下 4 项（不引入二级子菜单，保持菜单交互最简）：
1. **亮度/对比度…**：亮度（`-150..150`）、对比度（`-50..100`），实时可视区预览。
2. **色相/饱和度…**（`Ctrl+U`）：色相（`-180..180°`）、饱和度（`-100..100`）、明度（`-100..100`），支持「着色」复选框，实时可视区预览。
3. **去色**（`Shift+Ctrl+U`）：无弹窗，一步按 Rec.709 亮度权重转灰度（保持 RGBA 通道），支持选区限制与一步撤销。
4. **反相**（`Ctrl+I`）：无弹窗，一步对 RGB 取反（`255 - c`，保留 alpha），支持选区限制与一步撤销。

#### 3.2 技术架构（复用现有滤镜管线）
- 在 `src/filters/` 新增纯函数 `colorAdjust.ts`（`applyBrightnessContrast`、`applyHueSaturation`、`applyDesaturate`、`applyInvert`），仅操作 `Uint8ClampedArray`，在 Node 下可做精确像素单测。
- 接入 `filters.worker.ts` 与 `FilterSession`：自动获得可视区防抖预览、进度条、取消、选区限制（含 Step 23 羽化插值）、文字图层栅格化确认与 `PixelPatchCommand` 一步撤销。
- 对话框复用 `FilterDialog.vue` 的 CS5 布局与预览开关机制，避免重复造轮子。

---

### Step 25 — 分层工程文件（`.ops`）与本地草稿（P2）

#### 3.1 `.ops` 格式设计（零重型依赖、长期可演进）
采用标准 ZIP 容器（后缀 `.ops`），内部结构透明可读：
```
project.ops (ZIP)
├─ manifest.json      # schemaVersion: 1, width, height, activeLayerId, layers 元数据
└─ layers/
   ├─ <layerId>.png   # 每层像素表面（无损 PNG）
   └─ ...
```
- `manifest.json` 完整保存每个图层的 `id / name / visible / opacity / blendMode / x / y / text (TextSource)`；选区暂不持久化（或可选存为 `selection.png` 单通道）。
- **零外部大库**：导出端手写极简 Store（无压缩）ZIP 写入器（~120 行，因为 PNG 本身已压缩，ZIP 再压缩几乎无收益，且速度极快、零包体增长）；读取端实现标准 ZIP Central Directory 解析（支持 Store 与浏览器原生 `DecompressionStream('deflate-raw')`，Chrome 80+ / Firefox 113+ / Safari 16.4+ 全覆盖）。
- **入口统一**：
  - 打开对话框与全窗口拖放直接识别 `.ops` 文件，还原完整多图层与可编辑文字图层。
  - 「文件」菜单或导出对话框增加「保存工程（.ops）」选项。

#### 3.2 本地草稿恢复（可选子项）
- 若用户开启/允许，在文档变更防抖（如 5 秒无操作）后，将当前工程快照写入 `IndexedDB`（受容量上限保护，如最多保留最近 1–3 个未保存草稿；Toy iframe 隐私模式下静默降级禁用）。
- 页面重新打开时若有未正常关闭的草稿，顶部温和提示「检测到上次未保存的草稿，是否恢复？」。

---

## 4. 实施依赖关系与里程碑

```
Step 20（拆解 workspace.ts）
   ├──► Step 21（剪贴板 & 快捷工作流）
   ├──► Step 22（图层混合模式）
   └──► Step 23（椭圆选框 & 选区羽化）
            └──► Step 24（基础色彩调整，复用羽化插值与滤镜 Worker）
                     └──► Step 25（.ops 分层工程与草稿，持久化含 blendMode 的完整模型）
```

- **M8 — 生产力跃升（Step 20–22）**：代码库瘦身完成；截图粘贴、选区拷贝、16 种混合模式就绪，可直接发 `v1.2.0` 更新 B 站 Toy。
- **M9 — 修图闭环完善（Step 23–24）**：椭圆/羽化选区 + 亮度/对比度 + 色相/饱和度/去色/反相落地，日常修图核心链路全部打通，可发 `v1.3.0`。
- **M10 — 分层持久化（Step 25）**：支持 `.ops` 分层工程读写与本地草稿恢复，可发 `v1.4.0`。

---

## 5. 质量门禁与约束核对

每一步 PR 必须继续遵守既有工程底线：
1. **依赖方向**：`ui → app → tools → canvas → document → lib`，新增 `blendModes.ts`、`colorAdjust.ts` 等核心算法必须是无 DOM/无 Vue 的纯 TS 模块。
2. **包体与兼容**：零新增运行时 npm 依赖；入口 `index.html` 未压缩 ≤ 1MiB；零外部网络请求；兼容 Chrome / Edge / Firefox / Safari 16.4+。
3. **代码体量**：所有手写源码控制在 ESLint 1,000 有效行告警线以下。
4. **全量验证**：每个 Step 补齐单元测试 + Playwright 端到端测试，通过 `npm run lint`、`typecheck`、`test`、`e2e`、`pack`。

---

## 6. 决策拍板记录（已定）

1. **Wave 2 整体范围与节奏**：按完整路线顺序推进：`Step 20 → 21 → 22（发 v1.2）→ 23 → 24（发 v1.3）→ 25（发 v1.4）`。
2. **色彩调整的菜单呈现**：平铺在「图像」菜单分隔线后（亮度/对比度…、色相/饱和度…、去色、反相），不新增二级子菜单。
3. **图层混合模式数量**：采用 16 种 Canvas 2D 原生混合模式，同步实现软件路径公式保证双路径一致。
4. **`.ops` 工程与 IndexedDB 自动保存**：两者均纳入 Step 25（支持手动打开/保存 `.ops` 分层工程 + IndexedDB 本地未保存草稿恢复）。
