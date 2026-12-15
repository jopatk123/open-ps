# open-ps 架构设计（ARCHITECTURE）

> **已归档（2026-12-15）。** 本文档冻结为 Step 1–44 完成时的架构快照，不再作为现行说明维护。
> 现行技术选型、分层与模型见仓库根目录 [README.md](../../README.md)。同期产品快照见 [PRODUCT.md](./PRODUCT.md)，路线图快照见 [ROADMAP.md](./ROADMAP.md)。
> 文中 TypeScript 接口是当时的设计意图；实现命名可能已有调整。

## 1. 技术选型

| 层面 | 选择 | 理由 |
| --- | --- | --- |
| 框架 | **Vue 3**（`<script setup>` + Composition API） | owner 首选；单文件组件写密集的面板/对话框/选项栏很顺手；像素处理本来就不走框架，框架只负责外壳，选 Vue 还是 React 对核心影响很小，没有理由偏离首选。 |
| 状态 | **Pinia** | 与 Vue 3 官方配套，store 写法简单。只存 UI 状态和文档的"摘要"，**不存像素**（见 §4.5）。 |
| 构建 | **Vite** + **TypeScript**（`strict`） | 原生支持 Worker（`new Worker(new URL(...), { type: 'module' })`）、静态产物、`base: './'`。 |
| 渲染 | **Canvas 2D** + `OffscreenCanvas` | 能力足够（合成、变换、`globalAlpha`、`filter`、`drawImage` 缩放），调试简单。v1 不上 WebGL / WASM。 |
| 重计算 | **Web Workers** | 高斯模糊、锐化、选区扩展/收缩、大图洪水填充、智能填充（PatchMatch）。 |
| UI 组件 | 全部自绘 | 不用 Ant Design / Element Plus / Material 等组件库；CS5 外观靠自己的 CSS 变量和 SVG 图标。 |
| 测试 | **Vitest**（单元）+ **Playwright**（端到端冒烟） | 与 Vite 同源配置；纯算法在 Node 下测试，交互在真实浏览器中测试。 |
| 代码规范 | ESLint（`@typescript-eslint`、`eslint-plugin-vue`）+ Prettier + `vue-tsc --noEmit` | |

运行时依赖默认只有 `vue` 和 `pinia`。PDF 打开额外引入 `pdfjs-dist`（Mozilla PDF.js），**仅在用户打开 PDF 时动态 `import()`**，Worker、CMap、标准字体作为独立静态资源进 zip，不得打入 `index.html` 或首屏主包。导出扁平 PDF 不引入第二套 PDF 库，用自写的「JPEG → 单页 PDF」封装。其它新运行时依赖仍需在 PR 中说明理由。

## 2. 目录结构

```
open-ps/
├─ docs/                      # 规划文档（本目录）
├─ public/                    # 原样拷贝的静态资源（极少）
├─ scripts/
│  └─ pack.mjs                # dist/ → release/open-ps-<version>.zip
├─ src/
│  ├─ main.ts                 # 创建 Vue app、Pinia，挂载 App
│  ├─ app/                    # 应用层：把 document / tools / canvas / ui 粘起来
│  │  ├─ App.vue
│  │  ├─ stores/              # Pinia：workspace（薄入口）、shell、ui
│  │  ├─ workspaceHost.ts     # store 与协调模块共用的宿主形状
│  │  ├─ documentLifecycle.ts # 新建/打开/关闭/导出/画布与图像大小
│  │  ├─ layerActions.ts      # 图层 CRUD、不透明度手势、锁定、合并、栅格化
│  │  ├─ groupActions.ts      # 编组、解散、组显隐与折叠
│  │  ├─ maskActions.ts       # 从选区创建蒙版、反相、切换蒙版编辑目标
│  │  ├─ layerThumbs.ts       # 图层缩略图版本缓存与绘制
│  │  ├─ layerMenu.ts         # 面板/右键菜单项与可用性
│  │  ├─ layerOrder.ts        # 面板拖排预览用的图层顺序计算（转发 document/ops）
│  │  ├─ canvasSession.ts     # 视口、指针、工具上下文、自由变换会话
│  │  ├─ selectionActions.ts
│  │  ├─ clipboard.ts         # 内部剪贴板快照、paste 解析、PixelBlock ↔ PNG
│  │  ├─ clipboardActions.ts  # 拷贝/剪切/粘贴/从剪贴板新建/通过拷贝的图层
│  │  ├─ drafts.ts            # IndexedDB 未保存草稿（防抖写入、启动恢复）
│  │  ├─ textStyleActions.ts
│  │  ├─ commands/            # 命令注册表：菜单项 + 快捷键 + 可用性 + 执行（§7）
│  │  ├─ keyboard.ts          # 全局键盘分发（code 识别、IME/输入框过滤、临时工具）
│  │  └─ strings.ts           # 全部中文文案
│  ├─ document/               # 文档模型（纯 TS，不依赖 Vue）
│  │  ├─ Document.ts
│  │  ├─ layerSelection.ts    # 每文档多选集合与范围锚点（会话状态，不入工程）
│  │  ├─ Layer.ts
│  │  ├─ LayerGroup.ts
│  │  ├─ groupSession.ts
│  │  ├─ maskSession.ts        # 蒙版编辑目标（会话状态，不入工程）
│  │  ├─ Selection.ts
│  │  ├─ surface.ts           # 像素表面工厂：OffscreenCanvas / HTMLCanvasElement 兜底
│  │  ├─ history/
│  │  │  ├─ History.ts
│  │  │  ├─ Command.ts
│  │  │  └─ commands/         # PixelPatch、AddLayer、RemoveLayer、Reorder、SetSelection …
│  │  └─ ops/                 # 文档级操作：canvasSize、imageSize、crop、merge、layerLock、layerGroups、layerMask、blendModes、compositeLayers …
│  ├─ canvas/                 # 视口与渲染（不依赖 Vue）
│  │  ├─ Viewport.ts          # 缩放/平移数学、屏幕↔文档坐标
│  │  ├─ Compositor.ts        # 图层合成 + 合成缓存 + 脏矩形
│  │  ├─ ViewRenderer.ts      # 把合成结果画到屏幕 canvas
│  │  └─ overlays/            # 蚂蚁线、变换框、裁剪框、钢笔路径、笔刷光标
│  ├─ tools/                  # 12 个工具 + 自由变换模式
│  │  ├─ Tool.ts              # 工具接口
│  │  ├─ ToolManager.ts       # 当前工具、临时工具（空格/Alt）
│  │  ├─ move/                # 移动、画布点选命中、内容边界吸附与参考线
│  │  ├─ marquee/  magicWand/  crop/  brush/
│  │  ├─ eyedropper/  pen/  clone/  fill/  text/
│  │  └─ transform/           # 自由变换（编辑菜单触发的模式，不是工具栏工具）
│  ├─ filters/                # 高斯模糊、锐化（USM）、色彩调整、选区形态学
│  │  ├─ gaussianBlur.ts      # 纯函数，操作 RGBA 缓冲
│  │  ├─ unsharpMask.ts
│  │  ├─ colorAdjust.ts       # 亮度/对比度、色相/饱和度、去色、反相
│  │  ├─ morphology.ts        # 选区扩展/收缩
│  │  ├─ filters.worker.ts
│  │  └─ client.ts            # 主线程侧：任务派发、进度、取消
│  ├─ caf/                    # 智能填充（§10）
│  │  ├─ fill.ts              # 多尺度填充调度
│  │  ├─ patchMatch.ts        # 块搜索与纹理重建
│  │  ├─ coherentPatch.ts     # 高置信度纹理块匹配
│  │  ├─ blend.ts             # 泊松边缘融合
│  │  ├─ pyramid.ts           # 图像与选区降采样
│  │  ├─ caf.worker.ts
│  │  ├─ protocol.ts          # 主线程 ↔ Worker 消息类型
│  │  └─ client.ts            # 发送、进度、取消
│  ├─ export/                 # 文件进出
│  │  ├─ importImage.ts       # File → ImageBitmap → 新文档
│  │  ├─ importPdf.ts         # PDF.js 页 → ImageData（由 loadPdfEngine 动态加载）
│  │  ├─ loadPdfEngine.ts     # 动态 import 入口，避免 PDF.js 进入首屏
│  │  ├─ pdfRaster.ts         # PPI→像素、上限缩放（纯函数）
│  │  ├─ encode.ts            # 合成 → Blob（PNG/JPEG/WebP/扁平 PDF / .ops）
│  │  ├─ encodePdf.ts         # 合成 JPEG → 单页 PDF
│  │  ├─ zip.ts / crc32.ts    # Store ZIP 写入；Store/Deflate 读取
│  │  ├─ png.ts               # RGBA ↔ PNG（滤镜 0–4，8 位 RGB/RGBA）
│  │  ├─ opsManifest.ts       # `.ops` schemaVersion 1–2（groups / masks）
│  │  ├─ imageResolution.ts   # PNG pHYs / JPEG JFIF 分辨率读写
│  │  ├─ encodeOps.ts / importOps.ts
│  │  └─ download.ts          # <a download> + iframe 降级
│  ├─ ui/                     # CS5 外壳（Vue 组件）
│  │  ├─ shell/               # MenuBar、OptionsBar、Toolbar、DocumentTabs、PanelDock、StatusBar
│  │  ├─ canvas/              # CanvasHost.vue：承载屏幕 canvas，转发指针事件给 ToolManager
│  │  ├─ panels/              # LayersPanel.vue 及其行组件
│  │  ├─ dialogs/             # Dialog 基础组件 + 新建/打开/导出/画布大小/图像大小/…/拾色器
│  │  ├─ controls/            # 自绘基础控件：按钮、数值输入（可拖动标签）、滑杆、下拉、复选框
│  │  ├─ icons/               # 自绘 SVG 图标
│  │  └─ theme/               # tokens.css（CS5 浅灰配色、尺寸）、base.css
│  └─ lib/                    # 极小的通用工具：geometry（Rect/Point/Matrix）、id、color、emitter、limits、units（长度单位与分辨率）
├─ tests/
│  └─ e2e/                    # Playwright
├─ index.html
├─ vite.config.ts
└─ package.json
```

### 2.1 依赖方向（硬约束）

```
ui ──► app ──► tools ──► canvas ──► document ──► lib
                 │                     ▲
                 ├──► filters ─────────┤
                 └──► caf ─────────────┘
export ──► document, canvas(Compositor)
```

- `document/`、`canvas/`、`tools/`、`filters/`、`caf/`、`export/`、`lib/` **不得 import Vue 或 Pinia**。这样它们能在 Node 下单元测试，也能在 Worker 中复用纯函数。
- `ui/` 只通过 `app/`（store 与命令注册表）操作文档，不直接调用 `document/` 的修改方法。
- Worker 文件只 import 纯函数（`filters/*.ts`、`lib/`），不 import 任何 DOM 相关模块。
- 这条依赖规则在 Step 3 起用 ESLint `no-restricted-imports` 强制。

## 3. 核心概念总览

```
Workspace（app/stores/workspace，薄 store）
 ├─ documents / views / summaries  多标签；像素与视口不进 Pinia
 ├─ activeDocumentId
 ├─ 动作入口转发至 documentLifecycle / layerActions / canvasSession
 └─ 拾色器与当前工具在 shell store（全局共享），最近颜色与收藏随 preferences 保存

Document
 ├─ width, height                  画布尺寸（像素）
 ├─ layers: Layer[]                下标 0 = 最底层
 ├─ groups: LayerGroup[]           单层级组：连续顶层成员 ID，不改变像素栈
 ├─ activeLayerId
 ├─ selection: Selection | null
 ├─ history: History
 └─ view: ViewState                缩放、平移（每个文档独立，不进历史）

Layer（只有一种）
 ├─ id, name, visible, opacity, locked
 ├─ x, y                           像素表面左上角在文档中的偏移
 ├─ surface                        像素表面（OffscreenCanvas），尺寸可与文档不同
 ├─ mask?: Uint8Array              可选：与表面同尺寸的灰度蒙版
 └─ text?: TextSource              可选：有则为"文字图层"，栅格化 = 删掉它
```

## 4. 文档模型（`src/document/`）

### 4.1 Layer

```ts
export interface TextSource {
  content: string;
  fontFamily: string;
  fontSizePx: number;
  color: RGBA;
  align: 'left' | 'center' | 'right';
  leadingPx?: number | null;   // null / 缺省 = 自动行距
  tracking?: number;           // 千分之 em，默认 0
  scaleX?: number;             // %，默认 100
  scaleY?: number;
  fauxBold?: boolean;
  fauxItalic?: boolean;
  allCaps?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  effects?: TextEffects;      // 描边、投影和背景，缺省关闭
}

export class Layer {
  readonly id: LayerId;
  name: string;
  visible: boolean;
  opacity: number;            // 0..1
  blendMode: BlendMode;       // 缺省 'normal'；16 种 CS5 常用模式
  locked: boolean;            // 缺省 false；一档锁定，见 §16.3
  x: number;                  // 整数像素偏移
  y: number;
  surface: Surface;           // 像素
  mask?: Uint8Array;          // 存在 = 有图层蒙版；尺寸与 surface 一致
  text?: TextSource;          // 存在 = 文字图层；像素始终由 text 渲染而来并保持同步
}
```

设计要点：

- **只有一种图层**。是否"文字图层"只看 `text` 是否存在；合成、导出与合并读取 `surface`。面板用 `text` 是否存在来显示文字层标识。这就是与 BitMappery `LAYER_IMAGE` / `LAYER_GRAPHIC` 双类型的根本区别。
- 图层带偏移 `(x, y)` 且表面大小独立于文档：移动图层只改偏移，无损且 O(1)；移出画布的像素不丢（与 PS 一致）。
- 裁剪会把所有图层裁到新画布范围（与 CS5 默认"删除裁剪像素"一致），避免表面无限增长。
- `blendMode` 参与合成、导出与合并。浏览器通常使用 `globalCompositeOperation`。首次使用颜色加深或颜色减淡时，先检测原生 Canvas 的半透明混合结果，检测失败时对相交区域分块应用 `ops/blendModes.ts` 的 W3C 软件公式。Node 单元测试也使用该公式。底层像素完全透明时保留源色，合并后图层重置为 `normal` 且不透明度为 1，避免二次混合。

### 4.2 Surface（像素表面）

```ts
export type Surface = OffscreenCanvas | HTMLCanvasElement;
export function createSurface(w: number, h: number): Surface;      // 优先 OffscreenCanvas
export function get2d(s: Surface): OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export function readPixels(s: Surface, rect: Rect): ImageData;
export type PixelBlock = Pick<ImageData, 'data' | 'width' | 'height'>;
export function writePixels(s: Surface, data: PixelBlock, x: number, y: number): void;
```

- 2D 上下文统一以 `{ willReadFrequently: true }` 创建会降低绘制性能，因此**只在需要频繁读的临时表面上开启**，图层表面默认不开。
- 需要像素数组的算法（魔棒、填充、滤镜、CAF）统一经 `readPixels` 取出 `ImageData`，结果用 `writePixels` 写回。

### 4.3 Selection

```ts
export class Selection {
  readonly width: number;     // = 文档宽高
  readonly height: number;
  readonly mask: Uint8Array;  // 0 = 未选，255 = 完全选中，中间值为羽化权重
  readonly bounds: Rect;      // 非零像素的包围盒，用于加速
  readonly selectedPixels: number; // 按灰度加权的选中像素数，供魔棒显示选中比例

  static fromRect(docW, docH, rect): Selection;
  static fromEllipse(docW, docH, rect): Selection;     // 4×4 超采样抗锯齿
  static fromPolygon(docW, docH, points): Selection;   // 钢笔 v1
  combine(other: Selection, mode: 'replace' | 'add' | 'subtract' | 'intersect'): Selection;
  invert(): Selection;
  translate(dx, dy): Selection;
  isEmpty(): boolean;
}
```

- **不可变值对象**：每次修改产生新的 `Selection`，因此历史记录只需保存前后两个引用。
- 添加、减去、交叉仅扫描两个包围盒的并集外框、原包围盒或交集。平移逐行复制，未裁切时直接复用面积和形状信息。
- 灰度运算：`add` 为 `min(255, a+b)`，`subtract` 为 `max(0, a-b)`，`intersect` 为 `round(a*b/255)`，`invert` 为 `255-v`。`isRectangular` 仅当包围盒内全为 255。
- 文档尺寸的 `Uint8Array`（4000×3000 约 12MB）计入历史预算。`filters/morphology.ts` 当前在主线程使用曼哈顿距离变换（选中阈值为 ≥128），缩小时将画布外视为未选中区域。没有达到该阈值的像素时，扩展和缩小均保留原蒙版。`filters/feather.ts` 在包围盒加边距内做单通道高斯/盒式模糊。峰值低于半个灰度级时，将达到峰值一半的像素保留为最低非零权重 `1`。
- 绘画、填充、清除、滤镜、移动选区像素、拷贝与智能填充按 `mask/255` 加权，而不是硬切 0/255。
- 蚂蚁线：按 `mask[i] >= 128` 提取边界线段（缓存），在 overlay 层以虚线绘制，`lineDashOffset` 约每 120ms 推进一次。选区非空但全部 `< 128` 时仍生效，并提示边不可见。

### 4.4 Document

```ts
export class Document {
  readonly id: DocumentId;
  name: string;
  width: number;
  height: number;
  resolution: number;         // 像素/英寸，默认 72；只用于物理尺寸换算与导出元数据
  layers: Layer[];            // 0 = 最底层
  groups: LayerGroup[];       // 单层级组，成员在 layers 中连续
  activeLayerId: LayerId;
  selection: Selection | null;
  readonly history: History;
  dirty: boolean;             // 当前内容修订与已保存修订是否不同

  execute(cmd: Command): void;          // 执行并入栈
  commit(cmd: Command): void;           // 已在外部实时应用（如画笔），只入栈
  readonly events: Emitter<DocumentEvents>;
}

type DocumentEvents = {
  pixels: { layerId: LayerId; rect: Rect };   // 像素脏区（文档坐标）
  structure: void;                            // 图层增删、排序、属性、画布尺寸
  selection: void;
  history: void;
};
```

- **所有修改都经过 `execute` / `commit`**，没有第二条路径。UI 和工具都不直接改 `layers` 数组。
- `events` 是唯一的"变化通知"渠道：`Compositor` 订阅 `pixels`/`structure` 做脏区重绘；`app/stores` 订阅后刷新响应式摘要。

### 4.5 与 Pinia 的边界

- `Document` 实例用 `markRaw` 放进 store，**永不变成响应式对象**（否则 Vue 会代理 canvas 和大数组，既慢又出错）。
- store 维护每个文档的**响应式摘要**，供 UI 渲染：

```ts
interface DocumentSummary {
  id: DocumentId;
  title: string;                 // "未命名-1 @ 100% (图层 1, RGB/8)*"
  width: number; height: number;
  resolution: number;            // 像素/英寸
  zoom: number;
  hasSelection: boolean;
  canUndo: boolean; canRedo: boolean;
  undoLabel?: string; redoLabel?: string;
  layers: Array<{ id; name; visible; opacity; blendMode; locked; isText: boolean; thumbVersion: number }>;
  activeLayerId: LayerId;
  selectedLayerIds: LayerId[];
}
```

- 当前 `structure`、`selection`、`history`、`pixels` 事件都触发文档摘要重建。`thumbVersion` 来自按文档/图层隔离的会话缓存：像素变化或表面替换时递增，关闭文档时清理。
- `LayersPanel` 用小画布从图层表面缩放绘制缩略图（透明露棋盘格）；文字层仍显示 `T`。面板菜单与右键菜单走 `layerActions`，右键先选中目标层再执行；整层复制不走选区拷贝路径。

## 5. 历史记录（命令模式，`src/document/history/`）

```ts
export interface Command {
  readonly label: string;            // 中文，如"画笔"、"新建图层"，用于"撤销 画笔"
  apply(doc: Document): void;        // 执行 / 重做
  revert(doc: Document): void;       // 撤销
  readonly byteSize: number;         // 估算占用内存，供预算淘汰
}

export class History {
  constructor(opts: { budgetBytes: number });
  execute(doc: Document, cmd: Command): void;   // cmd.apply + push
  commit(cmd: Command): void;                   // 只 push（调用方已应用）
  undo(doc: Document): void;
  redo(doc: Document): void;
  clear(): void;
  canUndo / canRedo / undoLabel / redoLabel;
}
```

规则：

- 新命令入栈时清空 redo 栈；总 `byteSize` 超预算时从最旧处丢弃。内容修订号保留在当前状态和每个历史步骤中，历史淘汰和选区变化均不改变当前内容修订号。
- **一步用户操作 = 一个命令**。复合操作用 `CompositeCommand([...])` 包起来（例如"向下合并" = 修改下层像素 + 删除上层）。
- 主要命令类型：

| 命令 | 保存内容 | 用于 |
| --- | --- | --- |
| `PixelPatchCommand` | 图层 id + 脏矩形 + 前后两份像素数据 | 画笔、仿制、填充、删除、Alt+Backspace、滤镜、色彩调整、智能填充 |
| `MaskPatchCommand` | 图层 id + 脏矩形 + 前后灰度 | 蒙版画笔 |
| `SetLayerMaskCommand` | 图层 id + 前后整张蒙版 | 从选区创建蒙版、反相蒙版 |
| `ReplaceSurfaceCommand` | 图层 id + 前后 `surface`、偏移与蒙版 | 自由变换、图像大小、裁剪（每层一个，组合成 Composite） |
| `AddLayerCommand` / `RemoveLayerCommand` | 图层对象 + 下标 | 新建、复制、删除、合并 |
| `ReorderLayerCommand` | 前后下标 | 拖动排序 |
| `SetLayerPropsCommand` | 前后 `{name, visible, opacity, blendMode, locked, x, y}` | 重命名、显隐、不透明度、混合模式、锁定、移动工具 |
| `SetGroupsCommand` | 前后组列表与组编号增量 | 编组、解散、组显隐、组重命名 |
| `SetSelectionCommand` | 前后 `Selection` 引用 | 所有选区变化 |
| `ResizeCanvasCommand` | 前后宽高、选区与可选的分辨率；图层变更由同一步的其他命令记录 | 画布大小、图像大小（含只改分辨率）、裁剪 |
| `SetActiveLayerCommand` | — | **不入历史**（PS 也不记录选中图层的切换） |

- 画笔和移动工具将预览保留在视图中，松手时执行历史命令。取消操作时清除预览，文档和导出像素保持原样。
- 不透明度滑杆、移动工具拖动等连续操作在松手时只产生一个命令。
- 可选优化（不在 v1 必做）：`PixelPatchCommand` 按 256×256 瓦片存储，只存实际变化的瓦片。

## 6. 渲染与合成（`src/canvas/`）

### 6.1 坐标系

- **文档坐标**：像素，原点为画布左上角。
- **屏幕坐标**：CSS 像素，相对画布宿主元素。
- `Viewport` 持有 `zoom` 与 `pan`（文档原点在屏幕上的位置），提供 `toDoc(p)` / `toScreen(p)`，并负责 `devicePixelRatio` 换算（屏幕 canvas 的位图尺寸 = CSS 尺寸 × DPR）。
- 缩放以指针为中心：`pan' = p - (p - pan) * (zoom' / zoom)`。档位表与边界约束见 PRODUCT §5.2。

### 6.2 三层画面

```
屏幕 canvas（CanvasHost 内，每个文档标签共用一个，切换标签时换数据源）
  ① 粘贴板灰色背景
  ② 棋盘格（只在画布范围内）
  ③ 合成缓存（按 viewport 变换绘制；zoom ≥ 2 时关闭 imageSmoothing）
overlay canvas（叠在上面，同尺寸）
  ④ 蚂蚁线、裁剪框与压暗、变换框、钢笔路径、笔刷光标、文字编辑框占位
```

- **合成缓存**：每个文档一张文档尺寸的 `OffscreenCanvas`。`Compositor` 订阅 `pixels`/`structure` 事件，累积脏矩形，在下一帧只重合成脏区：清空脏区 → 从下到上 `drawImage(layer.surface)`（`globalAlpha = opacity`，`globalCompositeOperation` 取自 `blendMode`，跳过隐藏层）→ 叠加正在进行的笔触缓冲（见 §8.3）。LivePaint 先合入当前层缓冲，再按该层 `blendMode` 与 `opacity` 叠到下层。
- **按需渲染**：没有常驻循环。任何变化调用 `requestRender()`，用 `requestAnimationFrame` 合并到一帧；蚂蚁线动画是唯一的定时刷新，且只重画 overlay。
- 平移/缩放只重画 ①–③ 的屏幕投影，不触碰合成缓存，保证手感。
- 自由变换预览：在合成区域内对目标图层进行预乘 Alpha 的双线性采样，提交前保留原图层。
- 文档预览、导出与图层合并共用 `compositeLayers`。导出合成画布范围，合并保留结果图层在画布外的内容。

## 7. 命令注册表与键盘（`src/app/commands/`、`src/app/keyboard.ts`）

菜单和快捷键共用一张表，菜单从表生成，避免文案和键位两处维护：

```ts
interface AppCommand {
  id: string;                       // 'file.new'、'edit.contentAwareFill' …
  label: string;                    // 来自 strings.ts
  menu?: { menu: 'file' | 'edit' | 'image' | 'layer' | 'select' | 'effects'; order: number; separatorBefore?: boolean };
  shortcuts?: Shortcut[];           // 第一个用于菜单显示
  enabled?(ctx: AppContext): boolean;
  run(ctx: AppContext): void | Promise<void>;
}
interface Shortcut { code: string; ctrl?: boolean; shift?: boolean; alt?: boolean }
```

- `ctrl` 在 macOS 上自动匹配 `metaKey`；菜单显示按 CS5 顺序 `Shift+Alt+Ctrl+键`。
- 键盘分发顺序：
  1. 输入法组字时跳过全局快捷键。有模态对话框或菜单打开时，按键交给对应控件。
  2. 焦点在可编辑控件时，仅将 `Esc` 与 `Ctrl+Enter` / `⌘+Enter` 交给当前工具判断。焦点在按钮等可激活控件时，`Enter` 交给该控件。
  3. 裁剪、自由变换、钢笔和文字编辑模式优先处理各自的提交、取消快捷键。钢笔支持以 `Shift` / `Alt` 修饰 `Enter` 来合并选区。钢笔接管 `Backspace` 后，同一次长按始终跳过清除像素命令。
  4. 匹配命令注册表（带修饰键的组合）。`edit.paste`（`Ctrl+V`）标记为 `deferToNative`，由窗口 `paste` 事件读取 `clipboardData` 中的 `image/*`。系统图片与应用最近写入系统剪贴板的图片像素一致时，使用内部快照恢复源坐标。无系统图片时也使用内部快照。`file.newFromClipboard` 优先读取系统图像，缺少系统图像时使用内部剪贴板，成功后新开文档。「新建」对话框选择剪贴板预设时保留已读取的像素，用同一份数据展示尺寸和建档。
  5. 当前工具的按键（`[`、`]`、方向键…）。
  6. 无修饰键字母 → 切换工具（`V M W C B I P S G T`）；`D` → 拾色器复位。画布获得焦点且未编辑文字时，`Tab` 切换面板显隐。
- 临时工具由 `ToolManager` 处理：`空格` 按下 → 抓手，松开恢复；画笔/填充下 `Alt` → 吸管；仿制工具下 `Alt+点击` 为设定取样点（工具自身逻辑）。
- 匹配成功的组合一律 `preventDefault()`（`deferToNative` 除外），用于压掉浏览器的 `Ctrl+O`（打开文件）、`Ctrl+S`（保存网页）、`Ctrl+D`（书签）、`Ctrl+=`（页面缩放）等默认行为。浏览器保留键（PRODUCT §8.3）不注册。
- 完整快捷键表以 PRODUCT §6、§8.2 为准；实现时在 `commands/` 中一处定义，并有单元测试校验"无重复绑定"和"每个菜单项都存在"。

## 8. 工具（`src/tools/`）

### 8.1 接口

```ts
interface ToolPointerEvent {
  doc: Point;                // 文档坐标（浮点）
  screen: Point;
  pressure: number;
  buttons: number;
  shift: boolean; alt: boolean; ctrl: boolean;
  coalesced: Point[];        // getCoalescedEvents() 转成文档坐标，画笔用
}

interface Tool {
  readonly id: ToolId;       // 'move' | 'marquee' | 'magicWand' | 'crop' | 'brush' | 'eyedropper' | 'pen' | 'clone' | 'fill' | 'text'
  readonly cursor: (ctx) => string;          // CSS cursor 或自绘光标标记
  activate?(ctx: ToolContext): void;
  deactivate?(ctx: ToolContext): void;       // 必须收尾：提交或取消进行中的操作
  pointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  pointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  pointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  keyDown?(e: KeyboardEvent, ctx: ToolContext): boolean;   // true = 已处理
  drawOverlay?(g: CanvasRenderingContext2D, ctx: ToolContext): void;
}

interface ToolContext {
  doc: Document;
  viewport: Viewport;
  options: ToolOptions;              // 来自 tools store 的普通对象快照
  foreground: RGBA;
  requestRender(): void;
  execute(cmd: Command): void;
  setLivePaint(paint: LivePaint | null): void;
  ensureRasterized(then: () => void): boolean;   // 文字图层确认后栅格化并执行后续操作
}
```

- `CanvasHost.vue` 用 Pointer Events + `setPointerCapture` 统一收事件并转换坐标，再交给 `ToolManager`；工具不接触 DOM。拖动期间在当前窗口监听 `pointermove`、`pointerup` 和 `pointercancel`。仍按着时丢失捕获会尝试重新捕获并继续跟手（跨文档拖放除外，仍取消）；松手触发的丢失捕获会先等 `pointerup` 提交。收到 `pointercancel` 时，移动工具和选框创建提交最后一次预览，选框平移、套索等仍取消。`Escape` 始终放弃未完成操作。
- 工具选项（大小、容差…）存在 Pinia `tools` store，选项栏组件双向绑定；工具读取的是普通值快照。

### 8.2 各工具实现要点

| 工具 | 实现要点 |
| --- | --- |
| 移动 V | 无选区时预览图层偏移，松手执行 `SetLayerPropsCommand`。多选且无像素选区时，所选图层共用同一位移，一步撤销，预览走 `moveLayer` 的附加层 ID。有选区时仍只移动当前层选区内像素。选项栏「吸附」默认开启；拖动时以不透明内容外边界（选区移动则为浮动像素）按屏幕像素阈值对齐画布，并画出对应参考线。关闭吸附、方向键微移或没有内容边界时不吸附。单层整层移动可在选项栏输入图层原点；连续拖改走预览手势，松手一步撤销。选项栏「自动选择」默认开启；开启且无像素选区时，按下时从栈顶点选有 Alpha 的可见层（隐藏、零不透明度、完全透明点穿），未命中则不启动拖动。点到已选图层时保留多选并一起拖动。选中图层走 `Document.selectLayer`，不入历史。 |
| 选择 M | 拖动生成矩形或椭圆 → `fromRect` / `fromEllipse` → 按选项栏羽化 `featherSelection` → 按模式 `combine` → `SetSelectionCommand`。拖动中只在 overlay 画虚框/虚椭圆。 |
| 套索 L | 自由拖动收集采样点或逐点建立多边形，闭合后生成选区并羽化，首点决定组合模式。 |
| 魔棒 W | 按下时取当前图层或全画布合成像素，拖动更新容差预览，松手提交一次。取样 → 扫描线洪水填充（`连续`）或全图阈值（不连续）→ mask → `combine`。容差按 RGBA 各通道最大差判断。大图（> 400 万像素）放 Worker。 |
| 裁剪 C | overlay 画框与压暗；`Enter` 生成 `CompositeCommand`：每层 `ReplaceSurfaceCommand`（裁到新范围）+ `ResizeCanvasCommand` + 清除选区。 |
| 画笔 B | 沿合并后的指针采样点盖印，间距为笔尖直径的 25%，按选区裁剪并在缓冲区内记录各像素的最大覆盖度。预览和提交都先把笔触混入当前图层，再应用图层不透明度。松手执行一个 `PixelPatchCommand`。文字图层仅在首个盖印会改变像素时提示栅格化，确认后提交该盖印。蒙版编辑目标下改为混合灰度通道，松手执行 `MaskPatchCommand`，不栅格化文字。 |
| 吸管 I | 从合成缓存（所有图层）或当前图层读 1×1 / 3×3 → 写入拾色器。不入历史。拾色弹窗的 PickerSampler 通过 Dialog 背景插槽接收指针，用视口换算坐标后复用 workspace.sampleColor，只更新弹窗草稿。 |
| 钢笔 P | v1 维护折线点列表，overlay 绘制；`Enter` / `Ctrl+Enter` /「建立选区」→ `Selection.fromPolygon`（偶数-奇数扫描线，按像素中心判定）→ `combine`。修饰键 `Shift`/`Alt` 选择添加/减去/交叉。贝塞尔推迟：数据结构预留每个锚点的 `in/out` 控制柄字段但 v1 恒为空。 |
| 仿制 S | 与画笔共用盖印框架（`walkStroke` + `CoverageMap`）。`Alt+点击` 为当前文档设定取样像素，按下时从当前图层读取快照并按整数像素偏移取样。图层外源点视为透明，按覆盖度和笔触不透明度做预乘 alpha 插值。启用`对齐`时，完成的笔触会保留偏移供下一笔使用。 |
| 油漆桶 G | 当前层或可见合成画面取样 → 在选区内洪水填充并记录范围 → 消除锯齿、四邻扩展、应用羽化权重 → 仅在当前层混合前景色 → `PixelPatchCommand`。 |
| 文字 T | `TextEditor.vue` 使用原生 textarea 接收输入、选区和输入法，`app/textPreview.ts` 通过与提交共用的 `measureTextLayout` / `paintText` 预览。输入法组字或超限时回退到原生显示。首次拖选按字素定位，再编辑清空用分组感知的删除命令。文字按行排版：非零字距按字素簇测量和绘制，按所有字素的水平范围确定行宽（兼容 Safari 16.4+）。行距控制相邻行顶边间距，画布高度额外容纳末行文字和装饰线。支持水平/垂直缩放、仿粗斜体、全大写与自绘装饰线。`TextSource.effects` 为可选参数，旧工程缺省关闭全部效果。排版按效果扩展对称留边并保持锚点，先画圆角背景，再描边、填字，启用投影时整组字形只投影一次。新建使用 `AddLayerCommand`，再编辑与非编辑态调参使用 `ReplaceSurfaceCommand`。 |
| 自由变换 | `transform/` 维护变换框，参数栏、快捷操作和拖动共用一个预览会话。overlay 共用绘制与命中坐标，小尺寸时隐藏边点并向外移动角点。首次需要吸附时复用移动工具的内容边界缓存，收集画布及其他有效可见层的对齐坐标，会话内复用。移动用未取整的外框，缩放按手柄允许的运动方向修正。参考线只绘制在覆盖层。预览与提交使用同一仿射采样。整层整数平移可只更新图层坐标，选区整数平移可使用像素补丁，超出原图层时扩展表面。选区蒙版按同一变换更新，与像素改动一起撤销。 |

大图颜色选取和填充使用点击时的图层像素与选区。计算期间切换工具或文档、修改图层结构或选区、修改目标图层的像素，都会取消待处理的任务。

## 9. Worker 边界

### 9.1 通用约定

- `filters.worker.ts` 复用实例并以 `jobId` 关联请求；`caf.worker.ts` 每次任务独立创建，完成或取消后释放。
- 像素和选区缓冲区通过 `ArrayBuffer` **transfer** 传递。进度统一用 `0..1` 表示，由各自的 UI 展示。
- 取消：主线程直接 `worker.terminate()` 并在下次需要时重建。算法不需要支持协作式取消。
- 局部滤镜只发送需要的区域，即选区包围盒（加边距）与图层表面的交集。魔棒读取整个目标层。油漆桶按选区包围盒裁切取样范围，非矩形选区另传局部权重，零权重阻断连通与扩展。按取样像素数乘以扫描轮数估算开销，超过 400 万时交给 Worker，返回局部 mask 与写回范围。
- Worker 内只用纯函数，不触 DOM；`filters/*.ts` 的同一份函数在单元测试中直接调用。
- 打包：使用 Vite 的 `new Worker(new URL('./x.worker.ts', import.meta.url), { type: 'module' })`。若 Toy 环境不允许 module Worker 或跨源加载 Worker，改用 `?worker&inline`（Blob URL）作为构建开关，业务代码不变。

### 9.2 滤镜协议（示意）

```ts
type FilterRequest =
  | { type: 'gaussianBlur'; jobId: number; width: number; height: number; pixels: ArrayBuffer; radius: number }
  | { type: 'unsharpMask'; jobId: number; width: number; height: number; pixels: ArrayBuffer; amount: number; radius: number }
  | { type: 'colorAdjust'; jobId: number; width: number; height: number; pixels: ArrayBuffer; op: ColorAdjustOp }
  | { type: 'morphology'; jobId: number; width: number; height: number; mask: ArrayBuffer; op: 'expand' | 'contract'; px: number }
  | { type: 'floodFill'; jobId: number; width: number; height: number; pixels: ArrayBuffer; x: number; y: number; tolerance: number; contiguous: boolean; selection?: Uint8Array; antiAlias?: boolean; expand?: number };

type FilterResponse =
  | { type: 'progress'; jobId: number; value: number }
  | { type: 'done'; jobId: number; pixels?: ArrayBuffer; mask?: ArrayBuffer; bounds?: Rect | null }
  | { type: 'error'; jobId: number; message: string };
```

- 高斯模糊：三次盒式模糊近似（O(1) 每像素，与半径无关），按预乘 alpha 计算以避免透明边缘发黑；半径小（< 2）时用真实可分离高斯核。
- 锐化：`result = src + amount × (src − blur(src, radius))`，复用同一模糊函数。
- 色彩调整包含亮度/对比度、色相/饱和度（含着色）、去色（Rec.709）和反相（RGB 取反）。逐像素处理，保留 alpha，跳过全透明像素，无需模糊边距。去色与反相无对话框，复用同一 Worker 与 `FilterSession`。提交等待计算时，选区变动、图层结构变动或目标图层像素变动会取消当前计算。连续启动即时调整时，以最新启动的任务为准。
- 选区限制：Worker 返回整个区域的结果，主线程按选区 mask 混合回图层（未选中区域保持原像素），然后 `PixelPatchCommand`。
- 预览：对话框打开时以当前视口覆盖的完整像素为写入范围，参数变化时取消旧计算并防抖约 150ms。关闭预览或取消对话框时，取消计算并还原预览像素。确定时处理整个目标区域，无像素改动时直接关闭对话框。

## 10. 智能填充（CAF）

1. `app/contentAwareFill.ts` 读取选区包围盒及周围上下文，与当前图层表面求交，将 RGBA 像素和二值选区转交 Worker。所有非零权重的像素进入待填充区域，写回时按原蒙版权重混合。取样边距为选区长边的一半，限制在 64–512 像素。
2. Worker 内优先尝试完整纹理块匹配，以选区外的可见像素评估源块。找不到足够相似的源块时，使用多尺度 PatchMatch，按色差、可见梯度和源块重叠投票重建选区。源块避开选区。处理区域超过 524,288 像素时，先缩小搜索和融合的工作区域，再用原尺寸的源块细节重建输出。若缩小后每个格子都含选区、取样来源被吃掉，则把仍含原图像素的格子当作来源；原图本身没有可用像素时才失败。传给 Worker 的像素按 TypedArray 视图拷贝后再 transfer。
3. 融合阶段在线性光、预乘 alpha 空间解带保真项的泊松方程。选区外原图固定为边界，选区内以合成块的梯度引导，保真项限制整体颜色漂移。
4. Worker 通过 `progress`、`done`、`unavailable` 或 `error` 返回状态。成功时将像素缓冲区 transfer 回主线程，由 workspace 以一条 `PixelPatchCommand` 提交。任务期间可平移缩放，用户取消、离开文档或源数据发生编辑时终止 Worker。文字图层在确认后随像素补丁一起栅格化并可一步撤销。
5. `tests/fixtures/caf/` 提供确定性的回归样图，单元测试校验接缝与像素；发布包测试验证真实 Worker、取消和撤销。

本机 Node 24.22.2 的合成样图耗时参考（预热后 3 次取中位数，包含匹配、融合和原尺寸重建）。256 × 256 渐变图的 63 × 63 选区约 23 ms，512 × 512 纹理图的 119 × 91 选区约 54 ms，1536 × 1024 渐变纹理图的 419 × 299 选区约 183 ms。浏览器端完整流程还包含裁剪、Worker 启动及写回。

## 11. 文件进出（`src/export/`）

- 打开栅格：`File` → `createImageBitmap(file, { imageOrientation: 'from-image' })`（按 EXIF 方向）→ 新 `Document`（尺寸 = 图片尺寸）+ 名为"背景"的图层。超出 PRODUCT §8.4 上限时报错并不创建文档。分段扫描 PNG 第一个 `IDAT` 前的 `pHYs`（单位为米），或从 JPEG 文件头读取 JFIF APP0（像素/英寸或像素/厘米）。缺失或无效时为 72。
- 打开工程：`isOpsFile`（扩展名 `.ops`）→ 解析 ZIP → 校验 `manifest.json` → 解码各层 PNG → 还原 `Layer`（含 `text` / `blendMode` / `locked` / 偏移）。选区与历史为空；文档尺寸仍受 PRODUCT §8.4 上限约束。缺省未锁定。manifest 可选 `resolution`（1–9999），旧工程缺省为 72，超出范围拒绝打开；该字段不改变 schema 版本。
- 打开 PDF：`isPdfFile`（`application/pdf` 或扩展名 `.pdf`）→ 动态 `import('./importPdf')` → PDF.js Worker 读页数与 CropBox →「导入 PDF」对话框 → `page.render` 到 canvas（`scale = ppi / 72`，必要时再乘上限缩放）→ `ImageData` 走与栅格相同的 `documentFromImageData`。文档分辨率按实际栅格化长边计算（`长边像素 / 长边点数 × 72`），限制在 1–9999 PPI。像素取整或触及分辨率上下限时，物理尺寸会有偏差。PDF Worker 从发布包按需加载，构建时将其扩展名从 `.mjs` 改为 `.js`（Toy 对原路径返回 404），保留模块导出以支持主线程回退。CMap、标准字体和 Wasm 从包内 `pdfjs/binaries.json` 读取。选页与栅格化复用同一份 PDF.js 文档，成功、失败或取消后统一销毁加载任务。对话框按已完成页数显示进度，取消时中止当前页绘制，整份文件渲染完成后才打开文档标签。
- 导出栅格：`compositeLayers` 合成到离屏表面 → `convertToBlob({ type, quality })`（`HTMLCanvasElement` 兜底用 `toBlob`）；JPEG 先铺白底。PNG 在 IHDR 后写入（或替换）`pHYs`，JPEG 改写或插入 JFIF APP0 的像素/英寸（`export/imageResolution.ts`）。WebP 无通用分辨率字段，保持浏览器输出。
- 导出 PDF：与 JPEG 相同铺白合成 → `convertToBlob({ type: 'image/jpeg', quality })` → `encodeJpegAsPdf(blob, width, height, resolution)` 写成 PDF 1.4（Catalog / Pages / 单 Page / XObject 图像）。封装时只读取 JPEG 的前两个字节检查签名，按段拼接原始 Blob 与 PDF 结构。页面 MediaBox 为 `像素 × 72 / 分辨率` 点，A4 文档导出为 A4 页面。不嵌入 ICC、字体或多页。
- 导出 `.ops`：同步读取文档元数据（含分辨率）与各图层像素快照 → 无损 PNG → Store ZIP（`manifest.json` + `layers/<id>.png`）。不引入第三方压缩库。
- 长度单位：`lib/units.ts` 集中厘米/毫米与像素的换算、分辨率范围和 A4 尺寸。画布大小与图像大小对话框内部以像素（可含小数）保存输入，切换单位不丢精度，提交时取整。
- 下载：`URL.createObjectURL` + `<a download>`；栅格在 iframe sandbox 禁止下载时，导出对话框显示结果图并提示「右键另存为」。PDF 与 `.ops` 无法当 `<img>` 预览，降级为对象 URL + 中文说明，用户点击「已保存」后清 dirty。
- 本地草稿：`src/app/drafts.ts` 在文档变脏后防抖约 5 秒写入 IndexedDB（最多 3 份 `.ops` 快照）。IndexedDB 在写入事务中按更新时间淘汰旧草稿。恢复时沿用草稿的文档 ID 并保留记录。只有文档回到已保存修订、明确放弃修改或取消恢复时才删除对应草稿。隐私模式或写入失败时静默忽略。
- 文档名：打开时取文件名（去扩展名）；多页 PDF 第 2 页起为 `文件名-pN`。导出默认文件名 = 文档名 + 扩展名。
- 扁平导出与 `.ops` 都记录来源文档的已编码修订。下载请求发出后更新保存状态，预览降级路径等待用户点击「已保存」。

## 12. UI 外壳（`src/ui/`）

- **主题**：`theme/tokens.css` 定义全部颜色、字号、尺寸 CSS 变量（如 `--ps-panel-bg`、`--ps-pasteboard`、`--ps-highlight`、`--ps-menubar-h`）。组件只引用变量。
- **布局**：CSS Grid 固定区域——菜单栏 / 选项栏 / 工具栏 / 文档区（标签 + 画布宿主 + 状态栏）/ 右侧面板坞。尺寸参考：菜单栏约 22px、选项栏约 32px、工具栏单列约 36px 宽、标签约 22px、状态栏约 22px、面板坞约 250px。文字工具的「字符」面板停靠在图层面板上方，状态在 `ui.characterPanelOpen`；非编辑态调参逻辑在 `src/app/textStyleSession.ts`。
- **基础控件**自绘：菜单（含子项快捷键右对齐、禁用置灰、悬停展开相邻菜单的 CS5 行为）、按钮、可拖动标签的数值输入（CS5 "scrubby" 手感）、滑杆、下拉框、复选框、单选、对话框框架、进度对话框、确认框。
- **对话框**：统一的 `Dialog` 组件处理模态、拖动、`Enter`/`Esc`、焦点圈定；具体对话框只写表单。
- 全局禁用文本选中（`user-select: none`），输入框除外。

## 13. 测试

| 层级 | 工具 | 范围 |
| --- | --- | --- |
| 单元 | Vitest（Node） | `lib/` 几何与颜色；`Selection` 运算；`History` 入栈/撤销/重做/预算淘汰；文档 ops（画布大小、图像大小的偏移与尺寸计算、合并顺序）；`filters/` 纯函数（小尺寸固定输入 → 期望输出，允许 ±1 误差，含色彩调整）；洪水填充；命令注册表（无重复键位、菜单项完整）。 |
| 组件 | Vitest + `@vue/test-utils`（jsdom） | 少量：菜单渲染与禁用状态、对话框 Enter/Esc。不在 jsdom 中测试 canvas。 |
| 端到端 | Playwright（Chromium 和 Firefox 全量，WebKit 冒烟） | 当前覆盖发布包启动、菜单、工具快捷键、新建文档、图层面板、视口、文字图层、打开测试图与导出下载。覆盖绘制、魔棒、智能填充、自由变换、钢笔，以及「绘画 → 选区填充 → 裁剪 → 文字 → 导出」主流程。Step 17–18 覆盖打开夹具 PDF、导出扁平 PDF（`%PDF` 签名与品质对文件大小的影响）。Step 19 覆盖字符面板调参、编辑态不误提交与一步撤销。Step 24 覆盖反相/去色一步撤销、亮度/对比度预览与色相/饱和度对话框。Step 25 覆盖保存/打开 `.ops` 与草稿恢复。Step 26–31 覆盖安全向下合并/盖印、图层缩略图与菜单、移动工具自动选择、图层多选与批量显隐/移动/删除、精确移动位置输入与吸附开关、基础图层锁定。Step 32–33 覆盖图层组折叠/显隐/重排与从选区创建蒙版、反相。WebKit 只跑冒烟，避免三倍全量时间。必要时对画布截图做像素比对（带容差）。 |

需要 canvas 的单元逻辑尽量改写为操作 `ImageData` 形状的纯函数（`{ data, width, height }`），从而不依赖浏览器。

`npm run test:coverage` 使用 V8 统计 `src/` 下 TypeScript 和 Vue 源码，输出终端摘要、HTML 和 LCOV 报告。覆盖率现阶段用于追踪缺口。

## 14. 构建与发布

- `npm run dev`：Vite 开发服务器。
- `npm run build`：`vue-tsc --noEmit && vite build`，`base: './'`，产物 `dist/`。
- `npm run pack`：`scripts/pack.mjs` 把 `dist/` 打成 `release/open-ps-<package.json version>.zip`（`index.html` 在 zip 根）。
- `npm run lint` 包含源码有效行数检查，适用于手写 JS、TS、Vue、CSS、HTML。只含注释的行与空行不计，混合代码和注释的行计入。超过 1000 行告警，超过 1200 行报错。
- `npm run e2e` 构建 ZIP，使用 `unzip` 验证归档完整性并解压，检查根目录入口、子路径启动、首屏无外部请求、Toy 入口 `index.html` ≤ 1MiB。服务从解压目录启动。不把首屏 JS/CSS gzip 体积当作失败条件。
- GitHub Actions 运行 lint、类型检查、Vitest 覆盖率、打包和浏览器验收。覆盖率报告与通过验收的 ZIP 可作为 CI 产物下载，浏览器验收失败时上传 Playwright 报告。
- 开发和 CI 采用 `.nvmrc` 中的 Node 24.22.2，依赖用 npm 和 `package-lock.json` 安装。
- 浏览器支持：最新版 Chrome / Edge（主力）、Firefox、Safari 16.4+（`OffscreenCanvas` 2D）。不支持 IE、旧版 Safari。

## 15. 刻意的简化（决策记录）

| 决策 | 原因 |
| --- | --- |
| 单拾色器 | owner 要求；去掉交换/默认双色逻辑 |
| 选区为不可变 mask | 历史记录简单、可在 Worker 中处理 |
| Canvas 2D 而非 WebGL | 能力够用、调试简单；性能瓶颈出现后再局部替换 `Compositor` |
| 多级撤销而非 CS5 的 Ctrl+Z 切换 | 更符合当代用户习惯 |
| 不复用 BitMappery 代码 | 全新实现，避免继承其双图层类型设计与许可问题 |
| 取消首屏 300KB gzip 硬门槛 | 该预算不是 Toy 限制；入口 1MiB 与按需拆包才是硬约束。PDF.js 不得进入 `index.html` |
| PDF 只栅格化进出 | 文档模型只有像素图层；导出用自写 JPEG-in-PDF，避免再引入写库 |

## 16. Wave 3 图层工作流

实施顺序和每步验收标准见 [Wave 3 归档](./WAVE3_LAYER_WORKFLOW.md)，用户行为见 [产品规格](./PRODUCT.md#wave-3-图层工作流)。

### 16.1 合并与盖印（Step 26，已落地）

- `mergeDownCommand` 先把相邻两层合成到独立表面，再按正常混合、100% 不透明模拟放回图层栈。命令在两层影响的画布范围内分块比较合并前后的像素，验证通过后复用该表面。正片叠底依赖下方画面，正常混合的半透明像素也可能因为 8 位通道取整而变化。
- 画面有差异时，命令层拒绝合并，界面提示盖印可见图层。取消保持历史和画面原样。验证确认时的文档、目标图层和修订，避免提示针对的图层在确认前发生变化。
- 盖印复用 `compositeLayers`，在画布范围内合成已提交的可见内容，用 `AddLayerCommand` 加到最上方。验证透明像素、非正常混合、隐藏层、源文字仍可编辑和一步撤销。盖印范围和现有合并操作的画布外像素规则在各自测试中覆盖。

### 16.2 面板与移动工具（Step 27–30）

跨标签页拖拽由画布宿主延续指针捕获。移动工具交出所拖内容并清除源预览，文档切换可继续执行原有的工具清理。拖入目标标签后，可由悬停计时、进入画布或直接松手触发切换。画布放置由目标视口将鼠标位置映射为文档像素坐标，预览用临时图层栈局部合成。标签上松手则按源坐标或目标可见画布中心放置。松手时才执行插入图层及更新组结构的历史命令，跨文档取消直接丢弃预览。

> Step 27–30 已落地。

- **缩略图（Step 27，已落地）**。以文档和图层 ID 隔离缓存，按像素变化或表面替换失效。用小画布从原图层表面缩放绘制，合并同一帧的重复刷新，关闭文档时清理缓存。Pinia 摘要只携带标识和版本。覆盖笔触提交、撤销/重做、表面替换与多文档切换。
- **菜单（Step 27，已落地）**。图层操作统一走 `layerActions` 与现有命令可用性逻辑。右键命令以目标图层 ID 为准，复用整层复制路径；快捷键继续走当前的选区复制路径。覆盖不可用状态、菜单关闭后焦点恢复、输入框内按键与画布快捷键隔离。
- **画布点选（Step 28，已落地）**。画布按下时先让面板输入框失焦，提交待生效的数值。`hitTestLayer` 在画布范围内从栈顶向下命中，跳过隐藏和零不透明度层，文档坐标换成图层局部坐标后读取 1×1 Alpha，完全透明或矩形外点穿。自动选择仅在无像素选区时生效，命中后 `selectLayer` 再进入既有拖动会话，未命中不启动拖动。覆盖透明穿透、偏移、画布边界、面板不透明度提交和有选区时仍移动当前层。
- **长列表与多选（Step 29，已落地）**。用 `WeakMap<Document, …>` 维护选中 ID 集合和范围锚点，不写入工程。摘要携带 `selectedLayerIds`；活动层仍供单层工具使用。活动层若已不在选中集合中，则收拢为当前层。批量显隐/删除/重排与画布整层移动走 `CompositeCommand` 或一次顺序替换。菜单和动作复用 `document/ops/layerOrder.ts` 计算整组的置顶/置底顺序。拖排在列表边缘自动滚动，在列表内松手提交顺序。`Esc` 或 `pointercancel` 取消拖排，窗口失焦或单独丢失指针捕获时提交最后一次有效预览。
- **精确移动（Step 30，已落地）**。选项栏 `X / Y` 只在单层、无像素选区时写入，每次只更新对应坐标，连续拖改合并为一个 `SetLayerPropsCommand`。开启吸附且拖动产生位移时才计算 Alpha 外边界，图层局部边界按 `history.contentRevision` 与表面引用缓存，再结合当前图层偏移转为文档坐标。吸附阈值仍以屏幕像素定义；预览、提交和 overlay 参考线共用同一位移结果。参考线随拖动结束、取消或切换文档清理。方向键仍直接提交、不吸附。

### 16.3 锁定与持久化（Step 31，已落地）

- 锁定是可撤销的图层属性（`SetLayerPropsCommand.locked`）。`document/ops/layerLock.ts` 与 `canMergeDown` / `canMergeVisible` 供命令可用性、面板菜单、图层动作和画布工具共用。重排按实际参与移动的图层判断锁定，魔棒可读取锁定图层的像素来建立选区。锁定正在编辑的文字层会结束编辑，锁定滤镜目标会取消计算并恢复预览前的像素。填充写回经像素编辑命令检查，智能填充在提交前检查目标图层。
- `.ops` manifest 增加可选 `locked` 字段，缺省为未锁定。图层属性快照、工程编解码和草稿恢复同步该字段。图层多选、悬停、菜单和缩略图缓存属于会话状态，不写入工程。

## 17. Wave 4 图层组与蒙版

产品行为见 [图层组与蒙版](./PRODUCT.md#wave-4-图层组与蒙版)，交付与验收记录见 [Wave 4 归档](./WAVE4_GROUPS_MASKS.md)。

### 17.1 图层组（Step 32，已落地）

- 保留 `Document.layers` 的从下到上像素栈，新增文档级组记录（稳定 ID、名称、可见性、成员 ID）。成员在像素栈中连续，每层最多属于一组。面板将同组成员投影为带折叠状态的行树，折叠、组行焦点和多选属于文档会话状态。已有 `activeLayerId` 保持指向有效的像素层，选中组时，命令和画布工具入口共用可用性规则拦住单层编辑。
- 在文档操作层集中校验重排和成员变动。组仅接受连续的顶层图层，含锁定成员时禁用创建或解散。组内重排、顶层移动和置顶/置底使用各自的容器边界。新建默认在当前像素层所在容器插入，选中组行时在组上方新建顶层。删除最后一个成员时同时移除空组，仍至少保留一个像素层。组行执行单组操作，范围多选在当前展开的像素层行上工作，批量命令按实际作用范围检查组边界和锁定。
- 合成前按栈序解析有效显隐（像素层显隐与组显隐同时成立），保持成员与下方内容的原有混合顺序。缓存、实时预览、扁平导出、盖印、合并和 `hitTestLayer` 共用这套规则。向下合并仅允许同一容器内的相邻有效可见层，仍沿用 Step 26 的像素比对。合并可见仍产出单层，组元数据与层变更一起进入同一条历史，锁定检查覆盖全部会被移除或替换的层。
- 画布组平移复用 `LivePaint.moveLayer` 的多个图层 ID，提交时对全部成员应用同一个位移，包含隐藏成员。按有效可见成员内容的联合边界吸附，有效可见内容为空时跳过吸附。位置输入暂保留给单层；组拖排和整组平移在预览前检查实际移动集合内的锁定，并在提交前复核。结构与顺序变更原子提交，折叠只刷新面板。

### 17.2 图层蒙版（Step 33，已落地）

- 每层可选一张经大小校验的单通道 `Uint8Array`，尺寸与图层 `Surface` 一致，索引使用图层局部坐标。创建时将文档选区按 `x/y` 投影到表面，选区范围外取 0。反相对每个字节计算 `255 - value`。蒙版随图层位置移动，完整复制时深拷贝，包括跨文档复制。
- 在 `compositeLayers` 的源像素路径统一应用 `sourceAlpha × mask / 255`，再执行图层不透明度和混合模式；无蒙版层沿用现有绘制路径。分块处理蒙版与脏区交集。缓存、实时预览、导出、取色和盖印使用同一结果。命中测试和内容边界读取遮罩后的 Alpha，蒙版编辑使相关缓存失效。内容缩略图保留原像素，独立灰度缩略图跟随蒙版版本更新。
- 画笔复用 `CoverageMap`，在蒙版通道把原灰度按笔触覆盖率与不透明度混合到 0 或 255。实时预览和提交复用同一运算，通过蒙版脏矩形及前后字节补丁完成一步撤销。创建、反相和结构性几何更新的快照也计入现有历史内存预算。按下时捕获文档、图层及编辑目标，切换目标或目标被锁定时取消暂态笔触。无变化的笔触不创建历史条目。蒙版编辑目标属于会话状态。
- 整层仿射和图像重采样使用与像素相同的坐标映射同步采样灰度。仿射采样在源边缘延用最外一圈的蒙版灰度，像素采样负责计算边缘透明度。裁剪在平移原点前使用同一裁框截取像素和蒙版，画布扩边时随像素平移已有灰度。选区内移动和变换读取原始像素，合成时应用目标位置的蒙版。表面扩展时保留已有灰度，新区域默认全白。文字重渲染同样保留原覆盖，连续调整样式时以手势开始时的蒙版为准。几何预览和提交使用同一映射，替换表面与蒙版变更按一步撤销。
- 盖印和显式合并将可见结果烘焙到普通层，源蒙版可随撤销恢复。向下合并仍进行外观校验，避免输出层二次应用原蒙版。带选区的拷贝、剪切输出和 `Ctrl/⌘+J` 提取遮罩后的像素，不附带原蒙版；剪切在原内容上的删除动作仍由选区决定。整层复制保留蒙版的可编辑性。

### 17.3 工程格式与交付

- schema 1 作为旧格式读取，缺省为无组、无蒙版，并保留锁定缺省规则。含组或蒙版的工程写 schema 2，manifest 用 `requiredFeatures` 声明 `groups` / `masks`；未使用新增能力时仍写 schema 1。读取器遇到未实现的必需特性拒绝打开，避免旧版本重新保存时静默丢弃数据。
- 组记录存于 manifest；蒙版在对应图层条目记录文件引用，灰度字节存为独立 ZIP 条目。导入校验组归属、顺序、引用、画布与图层尺寸、蒙版长度和必需特性，失败时不打开半成品文档。保存采用现有工程快照时序，异步编码前同步捕获同一修订的层、组和蒙版。IndexedDB 草稿复用同一工程读写与校验。折叠、组行焦点及蒙版编辑目标不写入工程。
- 回归覆盖旧工程打开、工程往返、草稿恢复、取消预览、撤销重做，以及组与蒙版共同参与混合、导出、自动选择和持久化。

## Wave 5 工作区与编辑状态

- 历史面板通过 `History.timeline` 获取可撤销与可重做的步骤名称，跳转复用文档撤销与重做，不额外复制图层。历史预算淘汰后最早一步代表仍可恢复的状态。
- `documentLifecycle.encodeForExport` 在异步编码前记录修订与是否应保留工程。扁平导出多层、组、文字、蒙版和特殊图层属性时不移动保存点，原有草稿继续有效。关闭时保存工程只在相同修订确认后关闭标签。
- `placeImage` 在解码前记录目标文档与修订，插入素材和清空旧选区合为一次命令。合成复制复用 PNG 导出合成逻辑与应用内剪贴板。
- 橡皮擦和画笔共享覆盖度、选区与笔触历史。新图层填充使用目标蒙版与选区控制透明度，重试以源图层为输入，把新的随机种子传入 Worker，仅更新修补图层。对比使用临时隐藏预览。
- `preferences.ts` 只保存常用参数、字号与导出偏好。浏览器限制本地存储时沿用内存状态。
