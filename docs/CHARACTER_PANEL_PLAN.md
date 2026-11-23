# 文字工具「字符」调整面板实施方案与技术路线

> 状态：**已实施（Step 19）**。owner 拍板：切到文字工具即展开面板；一期不做基线偏移；改文字图层样式同步新建默认；扩充英文字体栈。

---

## 1. 背景与目标

当前文字工具（Step 12 落地）仅在顶部选项栏提供 4 项基础属性：字体、字号、对齐、颜色（前景色）。在日常修图、做封面/海报加字场景下，用户高频需要调整**行距、字距、粗斜体、水平/垂直拉伸、下划线/删除线、全部大写**等排版细节。

本方案目标是在**不破坏 open-ps 核心原则**的前提下，增加一个贴近 Photoshop CS5 手感的「字符」面板：

- **CS5 手感**：紧凑双列布局、图标 + scrubby（拖动标签/图标改数值）交互、文字工具选项栏一键开关面板。
- **概念模型保持简单**：继续沿用「单一像素图层 + 可选 `TextSource` 元数据」模型，继续沿用「单前景色」，不引入图层样式/富文本 DOM 树/外部字体包。
- **兼容性与体积约束**：零新增运行时依赖；兼容 Chrome / Edge / Firefox 及 **Safari 16.4+**（不依赖低版本缺失的 Canvas API）；适配 `1280 × 720` 最小窗口；所有文案集中管理于 `src/app/strings.ts`。

---

## 2. 原版 PS CS5 字符面板对照与取舍

| # | PS CS5 字符面板项 | 一期范围 | 说明与取舍理由 |
| --- | --- | --- | --- |
| 1 | 字体系列（Font Family） | **要做** | 复用并可适度扩充 `S.fonts` 系统字体栈；Web 端无权限可靠枚举本地字体表（且 Toy iframe 受限），不接 Local Font Access API。 |
| 2 | 字号（Font Size） | **要做** | `1–1000 px`，与选项栏双向同步，支持 scrubby 与输入。 |
| 3 | 行距（Leading） | **要做** | 支持「自动」（`null`，沿用 `Math.ceil(fontSize * 1.2)`）与自定义像素值（`1–2000 px`）。 |
| 4 | 字距调整（Tracking） | **要做** | 沿用 PS 单位 **千分之 em**（`-1000` ~ `1000`，默认 `0`），实际像素增量为 `tracking / 1000 * fontSizePx`；调字号时字距自动按比例缩放，符合 PS 肌肉记忆。 |
| 5 | 垂直缩放（Vertical Scale） | **要做** | `10%–1000%`（默认 `100%`）。 |
| 6 | 水平缩放（Horizontal Scale） | **要做** | `10%–1000%`（默认 `100%`）。 |
| 7 | 颜色（Color） | **要做** | 色块按钮，点击打开现有 CS5 拾色器，与前景色保持单色模型一致。 |
| 8 | 仿粗体 / 仿斜体（Faux Bold / Italic） | **要做** | 开关按钮；覆盖中文字体缺少多字重变体的常见场景。 |
| 9 | 全部大写（All Caps） | **要做** | 开关按钮；渲染时转换大写，**不破坏原始 `content`**，关闭后可无损还原。 |
| 10 | 下划线 / 删除线（Underline / Strikethrough） | **要做** | 开关按钮；Canvas 自绘装饰线，保证跨浏览器视觉稳定。 |
| 11 | 复位字符（Reset Character） | **要做** | 面板顶部提供一键复位按钮，将除字体/颜色外（或全部）排版参数恢复默认。 |
| 12 | 基线偏移（Baseline Shift） | **暂不做（待确认）** | 整段统一样式下，基线偏移在视觉上几乎等价于移动图层 `y` 坐标，意义有限；待未来支持局部选字样式时再引入。 |
| 13 | 字偶间距（Kerning，视觉/度量） | **明确不做** | 针对双字符间微调且依赖 OpenType GPOS 表，Canvas 2D 与整段样式模型均不支持。 |
| 14 | 小型大写 / 上标 / 下标 | **推迟** | 强依赖局部选字（富文本）；整段上标/下标实用性极低。 |
| 15 | 消除锯齿模式（锐利/犀利/浑厚/平滑） | **明确不做** | Canvas 2D 不暴露字形光栅化引擎参数，无法真实还原。 |
| 16 | 段落面板 / 语言 / 竖排 | **推迟** | 对齐方式继续留在选项栏；竖排文字涉及完整排版方向重构，单独评估。 |

---

## 3. UI 形态与交互设计

### 3.1 入口设计（不增顶级菜单）

- 严格遵守 `PRODUCT.md §6.1` 仅保留 6 个顶级菜单的约束，不新增「窗口」菜单。
- 参照 PS CS5 原版交互，在**文字工具选项栏（`OptionsBar.vue`）**前景色色块右侧、提交/取消按钮左侧，新增一个自绘 SVG 图标按钮：**「切换字符面板」**（`aria-pressed` 反映开关状态）。
- 面板标题栏右侧提供「复位字符」与「关闭（×）」按钮。
- 状态持久化在 `ui` store（如 `characterPanelOpen: boolean`，默认 `false`，避免在未用文字工具时占用右侧图层列表高度）。

### 3.2 停靠形态对比与选型

| 方案 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- |
| **方案 1：右侧 `PanelDock` 顶部可显隐停靠区** | 不遮挡画布（在 `1280×720` 下尤为关键）；天然复用 250px 宽度与 CS5 面板样式；无窗口层级/边界拖出/遮挡编辑框问题。 | 展开时会压缩下方「图层」面板可视高度（约占 230–250px，720px 高窗口下仍余 ~380px 给图层列表，足够容纳 10+ 图层）。 | **推荐采用** |
| 方案 2：可拖动浮动面板 | 更接近自由工作区。 | 容易遮挡画布和 `<textarea>`；需维护拖拽、视口约束、z-index 与 `onPointerDownCapture` 协作；工程复杂度高。 | 暂不采用 |

> `CharacterPanel.vue` 保持独立组件封装，未来若演进为多面板坞或浮动面板系统可直接复用。

### 3.3 面板布局草案（250px 宽，CS5 风格）

```
┌──────────────────────────────┐
│ [字符]                [↺][×] │ ← 面板标签行（与 LayersPanel 视觉一致）
├──────────────────────────────┤
│ 字体: [ 微软雅黑          ▼ ] │
│                              │
│  T  [ 24 px ]   A/A [ 自动▼ ] │ ← 字号 / 行距（自动或自定义 px）
│ VA  [  0    ]   颜色 [ ■■■ ] │ ← 字距（千分之 em） / 颜色色块
│ T↕  [ 100 % ]   T↔  [ 100% ] │ ← 垂直缩放 / 水平缩放
├──────────────────────────────┤
│ [B] [I] [TT] [U] [S]         │ ← 仿粗体 / 仿斜体 / 全大写 / 下划线 / 删除线
└──────────────────────────────┘
```

控件说明：
- 复用现有 `NumberField.vue`（支持 scrubby 拖动标签调值、方向键 ±1 / `Shift` ±10、失焦/回车提交、`change-end` 事件）。
- **行距控件**需支持「自动」模式：可做成「自动」复选/下拉预设 + 数值输入，或允许输入空值/点击「自动」切换回 `null`（显示占位 `自动`）。
- 图标全部自绘单色 SVG，登记在 `src/ui/icons/names.ts` 与 `Icon.vue`，不使用第三方图标或 Adobe 素材。

---

## 4. 数据模型设计

### 4.1 扩展 `TextSource`（`src/document/Layer.ts`）

保持 `Layer` 单一图层模型不变，仅扩展 `TextSource` 元数据：

```ts
export interface TextStyle {
  fontFamily: string;
  fontSizePx: number;
  color: RGBA;
  align: 'left' | 'center' | 'right';
  /** null = 自动行距（Math.max(1, Math.ceil(fontSizePx * 1.2))） */
  leadingPx?: number | null;
  /** 字距调整，单位千分之 em（-1000..1000，默认 0） */
  tracking?: number;
  /** 水平缩放百分比（10..1000，默认 100） */
  scaleX?: number;
  /** 垂直缩放百分比（10..1000，默认 100） */
  scaleY?: number;
  fauxBold?: boolean;
  fauxItalic?: boolean;
  allCaps?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
}

export interface TextSource extends TextStyle {
  content: string;
}
```

设计要点：
- 新增字段在类型上允许缺省，并在 `src/document/ops/renderText.ts` 提供纯函数 `resolveTextStyle(source)` 统一补齐默认值并做范围 clamp，确保已有单元测试、既有调用方与后续序列化向后兼容。
- `Layer.clone()` 与 `TextTool` 的 `before` 快照统一走深拷贝辅助函数（含 `color`），避免共享引用污染历史记录。
- `ToolOptions.text`（`src/app/stores/shell.ts` 与 `src/tools/Tool.ts`）同步扩展上述非颜色排版字段（颜色继续统一由 `shell.foregroundColor` 持有）。

---

## 5. 核心技术路线

### 5.1 Canvas 2D 排版与渲染引擎升级（`src/document/ops/renderText.ts`）

现有 `renderText.ts` 直接调用单行 `ctx.fillText(line.text, line.x, line.y)`，且写死 `TEXT_PAD = 2`。加入字符面板属性后，需解决三个底层问题：

1. **跨浏览器字距兼容（Safari 16.4+ 硬约束）**
   - `CanvasRenderingContext2D.letterSpacing` 在 Safari 17.2 才开始支持，而 `ARCHITECTURE.md §14` 要求支持 **Safari 16.4+**；且不同浏览器对行尾最后一个字符是否附加 `letterSpacing` 存在差异。
   - **技术选型**：**不依赖 `ctx.letterSpacing`**，改为自研逐字形排版管线：
     - 使用 `Intl.Segmenter(undefined, { granularity: 'grapheme' })`（Chrome 87+ / Firefox 125+ / Safari 14.1+，低版本自动降级 `Array.from(line)`）切分字素簇，避免把 emoji 或组合字符拆坏。
     - 当 `tracking === 0` 时，仍可直接整行测量与绘制（保留原生连字/字偶优化与最佳性能）。
     - 当 `tracking !== 0` 时，按字素逐个累加 `measureText(g).width + trackingPx`（末字符不加尾距），逐字绘制。
2. **缩放、仿粗体/仿斜体、全大写与装饰线**
   - **全部大写**：仅在排版与绘制前对显示字符串执行 `toLocaleUpperCase()`（或 `toUpperCase()`），`source.content` 保持原样。
   - **字体声明**：`ctx.font = "${fauxItalic ? 'italic ' : ''}${fauxBold ? '700 ' : ''}${fontSizePx}px ${fontFamily}"`。浏览器对无粗/斜体字重的中文字体会自动合成 faux bold / faux italic；若后续发现某些平台合成斜体失效，可在绘制层统一改用 `ctx.transform(1, 0, -Math.tan(12°), 1, 0, 0)` 倾斜矩阵。
   - **水平/垂直缩放（`scaleX` / `scaleY`）**：
     - 实际绘制前按 `(sx = scaleX / 100, sy = scaleY / 100)` 进行坐标变换，行宽按 `rawWidth * sx` 计算，行高按 `leadingPx`（若手动指定）或 `Math.max(1, Math.ceil(fontSizePx * sy * 1.2))`（自动模式）计算。
   - **下划线 / 删除线**：
     - Canvas 2D 无原生 `text-decoration`，需自绘矩形线条：
       - 线厚 `thickness = Math.max(1, Math.round(fontSizePx * sy * 0.06))`
       - 下划线位置：约在每行顶部向下 `fontSizePx * sy * 0.92`（或结合 `actualBoundingBoxDescent` 动态微调）
       - 删除线位置：约在每行顶部向下 `fontSizePx * sy * 0.48`
       - 仅对非空行绘制，宽度为该行渲染宽度。
3. **动态安全内边距（替代硬编码 `TEXT_PAD = 2`）**
   - 仿斜体右倾、仿粗体加粗、垂直缩放与下划线都可能超出名义字框，若固定 2px 会导致右边缘和底部被裁切。
   - 改为纯函数 `computeTextPadding(style)`：例如 `padX = Math.max(2, Math.ceil(fontSizePx * sx * (fauxItalic ? 0.25 : 0.08)))`，`padY = Math.max(2, Math.ceil(fontSizePx * sy * 0.15))`。
   - `TextLayout` 返回 `padX` / `padY`，`textSurfaceOrigin` 与 `TextTool` 的 `editAnchor` 统一读取该 padding，保证**多次反复编辑或调参时，文字锚点位置零漂移**。
   - 继续在创建 `Surface` 前调用 `assertLayerSurfaceSize(width, height)` 校验 `8192px / 6400 万像素` 上限。

### 5.2 编辑态与提交态一致性（WYSIWYG 路线权衡）

| 路线 | 机制 | 优势 | 局限 | 阶段建议 |
| --- | --- | --- | --- | --- |
| **路线 A：`<textarea>` CSS 同步映射 + Canvas 自绘提交** | 编辑态继续使用绝对定位 `<textarea>`，将字体/字号/行距/字距/粗斜体/全大写/下划线/删除线/缩放映射到 CSS；提交时由 `renderText` 落像素。 | **中文 IME（拼音/五笔/候选框）100% 原生稳定**；光标、选区、复制粘贴、方向键零维护成本；改动小、风险低。 | 编辑态与提交态在亚像素字宽、下划线粗细上有极轻微差异（与当前 Step 12 策略一致）。 | **一期采用** |
| **路线 B：隐藏 `<textarea>` + Canvas 实时绘制** | `<textarea>` 仅隐藏承接键盘与 IME，画布实时调用 `renderText` 并自绘光标与选区高亮。 | 编辑态与提交态 **100% 像素级一致**；支持未来局部选字富文本样式。 | 需自研完整光标定位、鼠标点击命中字符索引、拖拽选区、IME 组合下划线，复杂度高一个量级。 | **远期富文本阶段再考虑** |

路线 A 中 `CanvasHost.vue` 的 CSS 映射要点：
- `letterSpacing: "${trackingPx}px"`
- `lineHeight: "${effectiveLineHeight}px"`
- `fontWeight: fauxBold ? '700' : '400'`
- `fontStyle: fauxItalic ? 'italic' : 'normal'`
- `textTransform: allCaps ? 'uppercase' : 'none'`
- `textDecoration: [underline && 'underline', strikethrough && 'line-through'].filter(Boolean).join(' ') || 'none'`
- `scaleX / scaleY` 合并进 `transform: translateX(...) scale(${zoom * sx}, ${zoom * sy})`（同时注意 `lineHeight` 若已按未缩放坐标系指定，避免双重缩放，需在 `textEditorCss` 中统一换算公式并配单元测试验证）。

### 5.3 三种工作态的状态同步与历史记录（核心交互架构）

原版 PS 中，字符面板在以下三种状态下行为不同，必须通过清晰的状态机解耦：

```
用户修改字符面板参数
   │
   ├─ 状态 1：正在文字编辑态（workspace.textEditor !== null）
   │    → 直接更新 shell.toolOptions.text（及前景色）
   │    → <textarea> 立即实时预览
   │    → 不立刻产生历史命令；随本次文字提交（AddLayer / ReplaceSurface）合并为一步撤销
   │
   ├─ 状态 2：非编辑态，且当前选中图层是文字图层（activeLayer.isText === true）
   │    → 直接对当前文字图层生效！
   │    → 连续手势（scrubby 拖动）：实时重渲染预览（rAF 合并），松手（change-end）时
   │      用单条 ReplaceSurfaceCommand 提交前后快照（复用 LayersPanel 不透明度手势模式）
   │    → 离散操作（点粗体/斜体/下划线/全大写/换字体/选色）：立即渲染并一步入历史
   │    → 始终以当前图层锚点（editAnchor）重新计算 origin，保持文字对齐点不动
   │    → 若触发 LayerSurfaceSizeError：弹出中文 Toast，回滚本次未合法参数，保持上次画面
   │
   └─ 状态 3：非编辑态，且当前图层不是文字图层（或无文档）
        → 仅更新 shell.toolOptions.text 作为下次新建文字的默认样式，不入历史
```

**关键交互边界（必须处理）**：
1. **防止点击字符面板意外提交文字编辑**：
   - 当前 `src/app/App.vue` 的 `onPointerDownCapture` 会监听全局 `pointerdown`，只要点击目标不在 `.canvas-host, .options-bar, [role="dialog"]` 内，就会调用 `workspace.commitToolSession()`。
   - **修复方案**：引入统一语义属性 `[data-keep-text-session]` 标记字符面板根节点，并将 `onPointerDownCapture` 的白名单扩展为 `.canvas-host, .options-bar, [role="dialog"], [data-keep-text-session]`。
2. **防止面板输入快捷键误触文字编辑**：
   - 在字符面板 `NumberField` 内输入数字后按 `Enter` 或 `Esc`，应只提交/取消该数字字段（并 `stopPropagation`），**不能**直接把画布上的文字编辑会话提交或取消。
3. **图层切换回显**：
   - 切换当前选中图层时，若新图层为文字图层，字符面板自动展示该图层的样式；若在非编辑态，需明确是否同步覆盖 `shell.toolOptions.text`（建议：使用独立只读/可写派生视图，或与 PS 一致同步到 `toolOptions.text`，见 §8 待确认项）。
4. **文档切换 / 撤销 / 重做同步**：
   - 正在对文字图层做 scrubby 连续预览期间，若触发切换标签、关闭标签、撤销/重做或切换工具，必须先 `commitTextStyleGesture()`（与 `commitLayerOpacity()` 保持完全一致的生命周期收尾）。

### 5.4 颜色与前景色联动

- 严格遵守 `PRODUCT.md §2`「全局唯一前景色」原则。
- 字符面板中的「颜色」色块与工具栏前景色、选项栏文字颜色一致：
  - 编辑态 / 非文字图层态：点击色块打开现有 `ColorPickerDialog`，修改 `shell.foregroundColor`。
  - 非编辑态 + 选中文字图层：打开拾色器前先将拾色器初始色对齐当前文字图层颜色，确认后更新文字图层颜色并同步前景色，记为一步 `ReplaceSurfaceCommand` 历史。

---

## 6. 模块影响清单与依赖边界

严格遵循 `ARCHITECTURE.md §2.1` 依赖方向（`ui → app → tools → canvas → document → lib`），不引入新运行时依赖，注意单文件有效行数不超过 1000 行警戒线：

| 层级 | 文件 | 变更内容 |
| --- | --- | --- |
| `document/` | `src/document/Layer.ts` | 扩展 `TextSource` 类型与 `clone()` 拷贝逻辑 |
| `document/` | `src/document/ops/renderText.ts` | `resolveTextStyle`、逐字形排版（`tracking`）、`leadingPx`、`scaleX/Y`、`allCaps`、`fauxBold/Italic`、下划线/删除线自绘、动态安全 padding |
| `tools/` | `src/tools/Tool.ts`、`src/tools/text/TextTool.ts` | 同步 `ToolOptionsSnapshot.text`、`currentSource`、`editAnchor`（接入动态 padding）与变更比对 |
| `app/` | `src/app/stores/shell.ts` | 扩展 `toolOptions.text` 默认值与复位 action |
| `app/` | `src/app/stores/ui.ts` | 新增 `characterPanelOpen` 状态与 `toggleCharacterPanel` / `setCharacterPanelOpen` |
| `app/` | `src/app/stores/workspace.ts` | 扩展 `textEditorCss`、`loadTextStyle`；新增非编辑态文字样式手势预览/提交逻辑（建议抽独立辅助模块 `src/app/textStyleSession.ts`，避免 `workspace.ts` 逼近 1000 行阈值！） |
| `app/` | `src/app/App.vue` | `onPointerDownCapture` 放行 `[data-keep-text-session]` |
| `app/` | `src/app/strings.ts` | 集中新增字符面板全部简体中文文案与提示 |
| `ui/` | `src/ui/icons/names.ts`、`Icon.vue` | 新增字符面板按钮及字号/行距/字距/缩放/粗体/斜体/全大写/下划线/删除线/复位自绘 SVG 图标 |
| `ui/` | `src/ui/panels/CharacterPanel.vue`（新建） | CS5 风格字符调整面板 |
| `ui/` | `src/ui/shell/PanelDock.vue` | 顶部挂载可显隐的 `CharacterPanel`，下方保持 `LayersPanel` |
| `ui/` | `src/ui/shell/OptionsBar.vue` | 文字工具选项栏增加「切换字符面板」图标按钮 |
| `ui/` | `src/ui/canvas/CanvasHost.vue` | `<textarea>` 同步渲染行距、字距、粗斜体、全大写、下划线/删除线、缩放 |

> **代码体量预警**：`src/app/stores/workspace.ts` 当前已超 1000 行，实施时**不应继续往该文件堆叠大段逻辑**，应将文字样式实时预览/手势提交抽离到 `src/app/textStyleSession.ts`（参照 `src/app/filterSession.ts` 模式）。

---

## 7. 分阶段实施计划（小步走）

为降低回归风险、便于独立评审与测试，拆分为 3 个可独立验收的阶段：

### Phase A — 数据模型与渲染引擎升级（纯 TS，无 UI 改动）
- 扩展 `TextSource` 与 `resolveTextStyle`。
- 升级 `renderText.ts`：逐字形 `tracking`、自定义/自动 `leadingPx`、`scaleX/Y`、`fauxBold/Italic`、`allCaps`、`underline/strikethrough`、动态 padding 与锚点计算。
- 补齐 `renderText` 单元测试：默认向后兼容、字距正负值、自动/手动行距、水平/垂直缩放尺寸与锚点稳定、全大写不改原文本、超 8192 / 6400 万像素抛 `LayerSurfaceSizeError`。
- **验收**：`npm run lint`、`typecheck`、`test` 全绿，现有文字功能零回归。

### Phase B — 字符面板 UI 与编辑态联动
- 补齐 `strings.ts` 文案与 `Icon.vue` 自绘 SVG 图标。
- 实现 `CharacterPanel.vue`，接入 `PanelDock.vue` 与 `OptionsBar.vue` 开关按钮。
- 升级 `CanvasHost.vue` 与 `textEditorCss`，打通编辑态实时预览；修复 `App.vue` `onPointerDownCapture` 白名单与面板键盘事件隔离。
- 补齐组件测试（开关面板、控件双向绑定、复位按钮、输入框回车/Esc 不关闭文字编辑）。
- **验收**：编辑文字时可自由点击字符面板调参而不退出编辑态，提交后像素与预览一致，中文 IME 正常。

### Phase C — 非编辑态实时调参、历史合并与验收
- 抽离 `src/app/textStyleSession.ts`，实现非编辑态选中文字图层时的实时重渲染、scrubby 手势防抖与松手单步 `ReplaceSurfaceCommand` 提交、超上限回滚、切标签/撤销收尾。
- 补齐 Playwright 端到端测试：打开字符面板 → 调整字号/行距/字距/缩放/粗体/下划线 → 验证导出或画布像素变化 → 一步撤销还原 → 切换图层回显。
- 同步正式更新 `docs/PRODUCT.md`（§6.2、§6.3、§7）与 `docs/ARCHITECTURE.md`（§4.1、§8.2）。
- **验收**：`lint` / `typecheck` / `test` / `e2e` / `pack` 全部通过，入口 `index.html` 体积与无外部请求约束仍达标。

---

## 8. 待确认问题（已拍板）

1. **切换文字工具时的默认展开行为**：切到文字工具 `T` 即展开字符面板；切走其它工具时收起。停留在文字工具期间可手动关闭，再次切回文字工具仍会展开。
2. **「基线偏移」是否纳入一期**：一期不做。
3. **非编辑态修改文字图层时，是否同步更新全局新建文字默认值**：沿用 PS，同步到 `toolOptions.text`。
4. **系统字体列表是否同步扩充**：补充 Arial / Georgia / Times New Roman / Courier New / Impact / Verdana。
