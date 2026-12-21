# 阶段 S 执行报告：loader3D Spine 骨骼动画支持（方案 B 页面内运行时）

- 完成时间：2026-12-21
- 触发：用户询问「loader3D 基本都是 spine 动画，这块看一下有没有支持」→ 选型确认走方案 B（完整 Spine 运行时装进页面）
- 状态：验收通过（七套件全绿 + tsc 干净 + 真实工程实测渲染）

## 调研结论（fgui_game_42324 实测）

- 45 个 `loader3D` 节点 / 8 个源组件（展开后 118 处 / 13 组件），44/45 的 `url="ui://..."` 全部解析到 `spine` 资源（package.xml `<spine require="atlasId,pngId" anchor width height/>`）
- 20 个被引用的 spine JSON 全部 Spine 3.8.x（3.8.99，一个 3.8.78），atlas 文本 + PNG 单/双页图集
- 附件几乎全 region（mesh 仅 Xipai_dh/Px_zh/Px_gskh/Hu_psts 4 个文件）；0 IK / 0 transform 约束；94 个 slot 用 additive 混合
- XML 引用的 animation / skin 名全部存在（42 匹配 / 0 缺失）
- npm 无 3.8 版官方运行时（@esotericsoftware/spine-canvas 只有 4.x）；GitHub spine-runtimes 3.8 分支的 spine-ts/build/spine-canvas.js 可用（esbuild 压缩后 155KB）

## 决策与实现

选择方案 B：把 spine-canvas 3.8 运行时内联进渲染产物页面，用 canvas 实时播放动画（而不是静态首帧）。

| 文件 | 改动 |
|---|---|
| src/renderer/vendor/spine-canvas-3.8.min.js | vendor 的 spine-canvas 3.8（esbuild minify，顶部注释标注来源与分支） |
| src/parser/package-parser.ts | OtherResource 增 spine 字段：require / anchor / width / height / pma |
| src/parser/component-parser.ts | KNOWN_TYPES 加 loader3D；ParsedNode 增 spineRes（jsonFile/atlasFile/pages/anchor/width/height） |
| src/scene/scene-builder.ts | loader3D url 解析为 spine 资源（require 关联 atlas + png，同目标包内），构建期填充 node.spineRes |
| src/renderer/nodes/loader3d-node.ts | 新节点渲染文件（一类型一文件）：按 GLoader3D.UpdateLayout 语义计算布局（align/vAlign/autoSize/fill/shrinkOnly），输出 `<canvas data-fgui-spine=N>` 并登记任务 |
| src/renderer/spine-runtime.ts | 页面脚本生成：任务数据（json/atlas 文本内联 + png URL）+ spine 运行时 + 启动脚本（贴图加载→Skeleton→AnimationState→rAF 播放；SkinLoader 语义：animation/skin/loop/playing/frame）；内容包围盒采样扩展 canvas（FairyGUI 不裁剪溢出内容）；自绘 region 渲染补 blendMode（additive→lighter） |
| src/renderer/types.ts / html-renderer.ts | NodeRenderInput 增 spines 收集器；RENDERERS 注册 loader3D；页面尾部仅在有 loader3D 任务时注入脚本（无任务零输出零开销） |
| tests/fixtures/spinefx/ | 最小 spine 夹具（package.xml + loader3D 组件 + json/atlas/png） |
| tests/render-check.ts | 4 项断言：canvas 输出且无未支持上报 / 运行时与任务数据内联 / 无 url 占位不上报 / 布局参数 |

## 验收

- 七套件全绿（check / check:server / check:mcp / check:assets / check:diff / check:writer / check:convert）+ tsc --noEmit 干净
- 全量调查脚本复查：71 组件渲染，未支持清零（仅剩工程数据缺失的 loader url=ui://game_mah/NB）
- 真实工程截图实测：
  - EffectBtn（Anniu 动画，skin=guo）：zai 确认渲染出蓝色「过」字圆按钮 → 动画+皮肤正常
  - BoxKaWuXingMahAniView：4 组金色特效文字全部渲染（此前全为红框）；补内容包围盒扩展后火焰/白框等溢出特效不再被 100x100 节点盒硬裁；补充 additive 混合后火焰出现
  - playerHead：组件整体渲染正常无 regression

## 已知差异（设计取舍）

- 编辑器画布背景色 #9E9E9E 与渲染器 stage #5a5a5a 不同（既有差异，非本次引入）
- 截图与编辑器帧不同步属动画帧差异（播放中截屏），非渲染缺陷
- mesh 附件走 spine-canvas triangleRendering（clip 三角），blend 不生效（仅 additive 自绘 region 路径生效）；真实工程 mesh 文件少且 mix 混合场景不敏感

## 备注

- 参考：dev-docs/research/2026-12-21-渲染器未支持特性调查.md（来源调查），以及 32063b8 一并修复的跨包 pkg 属性 / movieclip 直挂 / blend=add（均已在同日前序提交完成）
- 遗留：loader3D 的 `visible="false"` 属性本轮未处理（渲染器全局可见性语义既有行为，组件级隐藏由 gearDisplay/控制器驱动）
