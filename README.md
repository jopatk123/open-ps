# open-ps

open-ps 是一个运行在浏览器里的轻量修图工具：**界面和手感像 Photoshop CS5，概念模型尽量简单**。面向 B 站 Toy 以静态 ZIP 发布，界面为简体中文。历史首发页面见 [B 站 Toy](https://www.bilibili.com/toy/open-ps/index.html)（slug `open-ps`，分类 TOOL）。后续包体更新走同一作品。

Wave 6 增加了无损调色。可在浏览器中选区修图、绘画、仿制、加字、变换和调色，支持 PDF 栅格化打开与扁平导出、`.ops` 分层保存及本地草稿恢复。画布大小与图像大小可用像素、厘米或毫米，可设置文档分辨率并一键设为 A4。图层面板支持真实缩略图、多选、混合、合并、锁定、单层级图层组和图层蒙版。移动工具支持画布点选、坐标输入、内容边界吸附、整组平移，以及拖到另一文档标签复制图层、组或选区。

空白工作区可直接粘贴截图。框选后可「智能填充」或「前景色填充」。通过「编辑 → 复制合成图片」可粘贴到其他应用，浏览器限制写入时提供应用内粘贴。按 `?` 查看快捷键。按 `T` 点击或拖选已有文字，`Shift` 单击另建，双击图层 T 缩略图可再编辑。`Ctrl/⌘ + Enter` 提交，`Esc` 取消。

多图层文档导出合成图片后仍保留未保存标记。若要下次继续编辑，请「文件 → 保存工程…」下载 `.ops`。

## 无损调色

从「图层 → 新建调整图层…」或图层面板底部的 ◐ 选择亮度/对比度、色阶、曲线、自然饱和度、色相/饱和度、色彩平衡或反相。选中调整层即可编辑，双击图标展开面板。拖动时使用独立缩小预览，松手按原图精度合成并记一步历史。双击滑块恢复默认值。原「图像」菜单仍直接修改当前像素层。

- 默认调整下方可见合成，图层组穿透。用眼睛按钮对比前后效果，不透明度控制强度。选择「创建剪贴蒙版」只调整紧邻的下方像素层，连续剪贴的调整层共享同一基底。普通像素层暂不支持作为剪贴层。
- 创建时选区会转成灰度蒙版并取消选中，撤销时一并恢复。无选区时默认全白，点击白色缩略图可用画笔隐藏或恢复局部调整。调整图标本身不接受绘画、滤镜和自由变换。
- 曲线与色阶支持 RGB、红、绿、蓝独立通道，直方图取自缩小的输入图像。曲线上单击加点，拖出图框删除内部点，也可输入精确数值。色相/饱和度支持六种颜色范围，色彩平衡可分别编辑阴影、中间调和高光。
- 保存为 `.ops` 可继续编辑。含调整层的工程需要支持版本 3 的客户端，旧工程仍可打开。调色基于 8 位 RGB，算法与 Photoshop 可能存在差异。

## 产品目标

1. **CS5 手感**：多文档标签、左侧工具栏、右侧图层面板、顶部菜单与选项栏尽量贴近 CS5。
2. **认知简单**：像素图层（可带文字信息）和调整图层；只有一个拾色器；底层「背景」是普通图层。
3. **智能填充是核心卖点**：Worker 中多尺度 PatchMatch + 泊松边缘融合。
4. **静态部署**：`vite build` 产出纯静态文件，不依赖后端和外部 CDN。

**明确不做**：PSD；可编辑 PDF；CMYK / 16 位 / 色彩管理；智能对象；动作、插件、云协作；WebGL / WASM / ONNX；组件库套壳 UI；移动端优化；简体中文以外的语言。

**后续候选（未排期）**：多路径管理面板；自由变换的斜切 / 扭曲 / 透视 / 变形；基础图层样式（投影 / 描边）；可命名历史快照与更长时间的本地版本管理。

## 架构

| 层面 | 选择 |
| --- | --- |
| 框架 | Vue 3（`<script setup>` + Composition API） |
| 状态 | Pinia：只存 UI 与文档摘要，**不存像素** |
| 构建 | Vite + TypeScript `strict`，`base: './'` |
| 渲染 | Canvas 2D + `OffscreenCanvas`（v1 不上 WebGL / WASM） |
| 重计算 | Web Workers（模糊、锐化、洪水填充、智能填充） |
| UI | 全部自绘，CS5 浅灰 CSS 变量 + SVG 图标 |
| 测试 | Vitest + Playwright |

运行时依赖默认只有 `vue` 和 `pinia`。打开 PDF 时动态 `import()` `pdfjs-dist`，不得打入首屏。扁平 PDF 导出为自写 JPEG-in-PDF。

### 分层与依赖

```
ui ──► app ──► tools ──► canvas ──► document ──► lib
                 │                     ▲
                 ├──► filters ─────────┤
                 └──► caf ─────────────┘
export ──► document, canvas(Compositor)
```

- `document/`、`canvas/`、`tools/`、`filters/`、`caf/`、`export/`、`lib/` **不得 import Vue 或 Pinia**。
- `ui/` 只通过 `app/`（store 与命令注册表）改文档。
- Worker 只 import 纯函数，不碰 DOM。ESLint `no-restricted-imports` 强制上述方向。

### 目录

```
src/
├─ app/          # 应用层：生命周期、图层/组/蒙版动作、命令、键盘、草稿
├─ document/     # 文档模型与历史命令（纯 TS）
├─ canvas/       # 视口、合成、覆盖层
├─ tools/        # 12 个工具 + 自由变换模式
├─ filters/      # 模糊、锐化、色彩调整、选区形态学
├─ caf/          # 智能填充（PatchMatch）
├─ export/       # 打开/导出栅格、PDF、.ops
├─ ui/           # 外壳、面板、对话框、控件、主题
└─ lib/          # 几何、颜色、单位、限制
```

### 文档模型

一个文档 = 从下到上的像素图层和调整图层 + 可选单层级组 + 可选图层蒙版 + 一个选区 + 一份历史。

- **Layer**：偏移 `(x, y)` 与独立表面（调整层只记录尺寸与 `adjustment` 参数）；可选 `text`（文字层）、`mask`（灰度蒙版）、`blendMode`、`locked`。
- **Selection**：不可变灰度 mask（0–255），羽化、加减交叉都走灰度运算。
- **Document**：所有修改经 `execute` / `commit`；`events` 通知合成器与摘要刷新。`Document` 用 `markRaw` 放进 Pinia，像素不变成响应式。
- **历史**：一步用户操作一条命令，按内存预算淘汰；画笔/移动在松手时提交。选中图层切换不入历史。
- **合成**：文档尺寸离屏缓存 + 脏矩形；平移缩放只重投影，不重合成。导出、盖印、合并共用 `compositeLayers`。

### 工程格式 `.ops`

标准 ZIP：`manifest.json` + `layers/<id>.png`，蒙版为 `masks/<id>.png`。含调整图层时使用版本 3，声明 `adjustments`，在清单中记录参数、剪贴状态与蒙版尺寸，省去调整层的像素 PNG。其余工程未使用组、蒙版或工作路径时 `schemaVersion: 1`；含组、蒙版或工作路径时为 `2` 并声明 `requiredFeatures`。每份文档可保存一条工作路径（声明 `workPath`，包含锚点、方向柄与闭合状态）。不保存选区与历史。分辨率可选，旧工程缺省 72。IndexedDB 草稿复用同一编解码（最多 3 份，脏后约 5 秒写入）。

### 容量与发布

- 文档单边 ≤ 8192 px，总像素 ≤ 6400 万。历史预算默认 512 MiB。
- `npm run pack` 产出 `release/open-ps-<version>.zip`，`index.html` 在 zip 根。入口未压缩 ≤ 1 MiB；相对路径；零外部请求。
- 浏览器：最新 Chrome / Edge、Firefox、Safari 16.4+。

## 菜单

快捷键为实际绑定。括号内为与 PS 的差异说明。Windows 显示 `Ctrl`，macOS 映射为 `⌘`。

#### 文件

| 菜单项 | 快捷键 | 说明 |
| --- | --- | --- |
| 新建… | `Alt+Ctrl+N`（PS 为 `Ctrl+N`，被浏览器保留） | 名称、预设、宽高、背景内容；可选剪贴板图像建档 |
| 从剪贴板新建 | — | 按剪贴板图像尺寸新开标签 |
| 打开… | `Ctrl+O` | PNG / JPEG / WebP / GIF / BMP / PDF / `.ops` |
| 保存工程… | — | 预选「工程 (.ops)」 |
| 导出（另存为）… | `Shift+Ctrl+S`，`Ctrl+S` 同样打开此对话框 | PNG / JPEG / WebP / 扁平 PDF / `.ops` |

#### 编辑

| 菜单项 | 快捷键 | 说明 |
| --- | --- | --- |
| 撤销 | `Ctrl+Z` | 多级撤销 |
| 重做 | `Shift+Ctrl+Z`、`Ctrl+Y` | 多级重做 |
| 智能填充 | `Shift+F5`、`Shift+Backspace` | 当前图层选区的内容识别填充 |
| 拷贝 | `Ctrl+C` | 选区内像素，无选区则整层 |
| 复制合成图片 | — | 可见合成结果 |
| 剪切 | `Ctrl+X` | 拷贝并清除源像素 |
| 粘贴 | `Ctrl+V` | 内部快照或系统图像 |
| 自由变换 | `Alt+Ctrl+T`（PS 为 `Ctrl+T`，被浏览器保留） | 移动、缩放、旋转、翻转、数值输入 |

#### 图像

| 菜单项 | 快捷键 | 说明 |
| --- | --- | --- |
| 画布大小… | `Alt+Ctrl+C` | 改画布范围，可设为 A4 |
| 图像大小… | `Alt+Ctrl+I` | 缩放或只改分辨率 |
| 亮度/对比度… | — | 当前图层，受选区限制 |
| 色相/饱和度… | `Ctrl+U` | 含着色 |
| 去色 | `Shift+Ctrl+U` | Rec.709 |
| 反相 | `Ctrl+I` | RGB 取反 |

#### 图层

| 菜单项 | 快捷键 | 说明 |
| --- | --- | --- |
| 复制图层 | `Ctrl+J` | 无选区整层；有选区则通过拷贝的图层 |
| 复制图层到… | — | 当前文档或新建文档 |
| 新建图层 | `Shift+Alt+Ctrl+N`（PS 的 `Shift+Ctrl+N` 被浏览器保留，此组合即 PS 的"静默新建图层"） | 当前层上方透明层 |
| 新建调整图层… | — | 选择七种无损调整之一 |
| 图层编组 | `Ctrl+G` | 连续顶层图层，单层级 |
| 取消编组 | `Shift+Ctrl+G` | 含锁定成员时禁用 |
| 向下合并 | `Ctrl+E` | 无法保持外观时提示改用盖印 |
| 合并所有图层 | `Shift+Ctrl+E` | 可见图层烘焙为一层 |
| 盖印可见图层 | `Shift+Alt+Ctrl+E` | 合成放到最上方新层 |
| 栅格化 | — | 仅文字图层 |

#### 选择

| 菜单项 | 快捷键 | 说明 |
| --- | --- | --- |
| 全选 | `Ctrl+A` | 整张画布 |
| 取消选择 | `Ctrl+D` | 清除选区 |
| 反选 | `Shift+Ctrl+I`、`Shift+F7` | `Shift+F7` 为备用键 |
| 羽化… | `Shift+F6` | 0–250 px |
| 扩展/缩小选区… | — | 1–100 px |

#### 特效

| 菜单项 | 快捷键 | 说明 |
| --- | --- | --- |
| 重复上次特效 | `Ctrl+F` | 最近确认的模糊或锐化 |
| 高斯模糊… | — | 半径 0.1–250 px |
| 锐化… | — | USM |

无菜单但保留的操作：`Delete` / `Backspace` 清除选区像素；`Alt+Backspace` 前景色填充；空格临时抓手；`[` `]` 调笔刷；`D` 拾色器复位白色；`Tab` 显隐面板。浏览器保留 `Ctrl+N` / `Ctrl+T` / `Ctrl+W` / `Ctrl+Tab` / `Ctrl+1`–`9` 等，不注册。标签切换与关闭只用鼠标。

## 工具栏

12 个工具，单列，字母键切换（无修饰键）。不做同组 `Shift+字母` 循环。

| # | 工具 | 键 | 行为要点 |
| --- | --- | --- | --- |
| 1 | 移动工具 | `V` | 整层或多选位移；有选区则移选区内像素；自动选择、吸附、X/Y |
| 2 | 选择工具 | `M` | 矩形 / 椭圆选框，羽化，加减交叉 |
| 3 | 套索工具 | `L` | 自由拖画或多边形逐点 |
| 4 | 魔棒工具 | `W` | 单击取色，拖动预览容差 |
| 5 | 裁剪工具 | `C` | `Enter` 裁掉框外像素 |
| 6 | 画笔工具 | `B` | 圆形 / 预设 / 图片笔尖；Alt 临时吸管 |
| 7 | 橡皮擦工具 | `E` | 擦至透明；蒙版上隐藏 |
| 8 | 吸管工具 | `I` | 写入拾色器 |
| 9 | 钢笔工具 | `P` | 单击加点，拖出贝塞尔曲线，点击起点闭合，Enter 建立选区 |
| 10 | 仿制工具 | `S` | `Alt+点击` 设取样点 |
| 11 | 油漆桶工具 | `G` | 容差填充前景色 |
| 12 | 文字工具 | `T` | 横排、整段统一样式、字符面板与文字效果 |

工具栏底部拾色器默认白色。画笔无选区时右键打开笔刷预设；有选区时 `Q` 切换红色遮罩预览。

## 图层与工作区

- 面板顶部可切换缩略图大小，按名称和类型查找（Enter 下一个，Shift + Enter 上一个）。聚焦图层行按 F2 改名，Tab 或 Shift + Tab 连续改名。选区建好后可用面板底部的蒙版按钮。
- Alt 点眼睛独显图层或组，再点恢复。沿眼睛列拖动可连续显隐，松手后一步撤销。Ctrl/⌘ 点图层缩略图可按原始像素透明度载入选区，点名称仍可多选。
- 图层面板中可用 Ctrl/⌘ 点选多层，Shift 连选。调整混合模式和不透明度会统一应用到选中层，含锁定层时禁用。复制时每个副本紧邻原层并保留分组，整批操作可一步撤销。
- 16 种混合模式（正常、变暗组、变亮组、对比组、差值/排除、HSL 组）。向下合并保持画面，无法保持时改用盖印。
- 将图层拖到组标题中央加入或切换组，拖到组外排序可移出。移走最后一个成员时自动移除空组。按住 Alt 拖动图层可在落点复制。
- 单层级组：连续顶层成员，不做嵌套、组级混合或组级蒙版。
- 图层蒙版：从选区创建灰度遮罩；画笔隐藏/恢复；随工程保存。
- 右侧可折叠历史面板；空白工作区支持双击打开、拖放、新建、粘贴。
- 单张图片拖入当前画布则置入新图层并进入自由变换；多文件 / PDF / 工程仍独立打开。

## 开发

项目以 Node 24.22.2 为开发和 CI 基准。使用 nvm 时，运行 `nvm install` 和 `nvm use` 读取 `.nvmrc`。

```bash
npm ci
npm run dev            # 开发服务器
npm run lint           # ESLint（含源码有效行数）+ Prettier 检查
npm run typecheck      # vue-tsc
npm test               # Vitest 单元与组件测试
npm run test:coverage  # coverage/index.html 与 lcov
npm run build          # dist/（相对路径）
npm run pack           # release/open-ps-<version>.zip
```

发布验收需要 PATH 中的 `unzip` 和 Playwright 浏览器：

```bash
npx playwright install --only-shell chromium firefox webkit
npm run e2e            # 打包、校验 ZIP、Chromium/Firefox 全量 + WebKit 冒烟
```

菜单与工具清单以本文「菜单」「工具栏」两节为测试期望来源（`tests/unit/productDoc.ts`）。产品或分层约定变化时先改本 README，再改代码。

## 归档

Step 1–44 期间的规划快照已移入 `docs/archive/`，不再作为现行规格维护：

| 文档 | 内容 |
| --- | --- |
| [docs/archive/PRODUCT.md](docs/archive/PRODUCT.md) | 完成时的产品规格全文 |
| [docs/archive/ARCHITECTURE.md](docs/archive/ARCHITECTURE.md) | 完成时的架构设计全文 |
| [docs/archive/ROADMAP.md](docs/archive/ROADMAP.md) | 里程碑与后续候选快照 |
| [docs/archive/ROADMAP_V1.md](docs/archive/ROADMAP_V1.md) | Wave 1（Step 1–19）分步记录 |
| [docs/archive/WAVE2_PLAN.md](docs/archive/WAVE2_PLAN.md) | Wave 2（Step 20–25）设计归档 |
| [docs/archive/WAVE3_LAYER_WORKFLOW.md](docs/archive/WAVE3_LAYER_WORKFLOW.md) | Wave 3（Step 26–31）交付归档 |
| [docs/archive/WAVE4_GROUPS_MASKS.md](docs/archive/WAVE4_GROUPS_MASKS.md) | Wave 4（Step 32–33）交付归档 |

open-ps 是独立的全新实现，不包含 BitMappery 的代码，也不使用 Adobe 的图标或素材；「Photoshop CS5」只用作交互参照。

### 钢笔与工作路径

按 P，单击画直线，按住拖动拉出曲线。拖动锚点移动，点击线段插点，单击起点闭合。按住 Ctrl（Mac 用 ⌘）拖动未闭合路径的起点可避免闭合。选中锚点可用方向键微移，Shift 加速至 10 px。Shift 拖动约束到 45°，Alt 拖动方向柄单独调一侧，Alt 单击锚点去掉方向柄。Delete 删除选中锚点，Backspace 先撤回闭合再逐点回退，Esc 放弃路径。路径操作可随文档撤销、重做。

每份文档保留一条工作路径。切换工具后可继续绘制。至少三个锚点时按 Enter 建立选区，开放路径会自动连接首尾。之后点击「编辑路径」继续调整，或在画布上开始新路径替换旧路径。保存 .ops 可保留路径。
