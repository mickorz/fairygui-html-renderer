import type { ParsedComponent, ParsedNode } from "../parser/component-parser.js";
import type { FairyPackage } from "../parser/package-parser.js";

// 渲染器共享类型：各节点渲染文件（nodes/*.ts）与入口（html-renderer.ts）共用

export interface RenderContext {
  pkg: FairyPackage;
  /** 把资源绝对路径转换为产物 HTML 中的 URL */
  toAssetUrl: (absFile: string) => string;
}

export interface UnsupportedItem {
  nodeId: string;
  reason: string;
}

/** gear 解析后的几何（gearXY/gearSize 默认页覆盖后的最终位置） */
export interface Geo {
  xy: [number, number];
  size?: [number, number];
}

/** loader3D（Spine）渲染任务：节点渲染文件收集，html-renderer 统一输出内联运行时与启动脚本 */
export interface SpineJob {
  /** 页内唯一序号（对应 canvas data-fgui-spine 属性） */
  idx: number;
  /** 资产 key（骨架 json 文件路径） */
  asset: string;
  animation: string;
  skin: string;
  loop: boolean;
  playing: boolean;
  /** 非播放时的帧位置（0-100 百分比，SpineLoader 语义） */
  frame: number;
  /** canvas CSS 尺寸 */
  w: number;
  h: number;
  /** 内容缩放（fill/shrinkOnly 计算结果） */
  sx: number;
  sy: number;
  /** 内容对齐偏移 */
  nx: number;
  ny: number;
  /** 骨架锚点在内容盒内的位置 */
  ax: number;
  ay: number;
  /** 是否使用三角剖分渲染（含 mesh 附件时开启） */
  tri: boolean;
}

export interface SpineAssetData {
  /** 骨架 JSON 文本 */
  json: string;
  /** atlas 文本 */
  atlas: string;
  /** 图集页名（basename） -> 贴图 URL */
  pages: Record<string, string>;
}

export interface SpineCollect {
  assets: Map<string, SpineAssetData>;
  jobs: SpineJob[];
}

/** 单个节点的渲染输入：分发层（html-renderer）组装后传给各节点渲染文件 */
export interface NodeRenderInput {
  node: ParsedNode;
  /** 节点所在场景 */
  comp: ParsedComponent;
  ctx: RenderContext;
  geo: Geo;
  /** gearDisplay 判定的隐藏样式前缀（"" 表示可见） */
  gearStyle: string;
  /** gearColor 默认页覆盖色（未命中为 undefined） */
  colorOverride?: string;
  stack: string[];
  unsupported: UnsupportedItem[];
  /** image 染色收集（renderHtml 末尾生成 SVG defs） */
  tints: Set<string>;
  /** loader3D Spine 任务收集 */
  spines: SpineCollect;
  /** 递归渲染子场景（component/list 用） */
  renderChildren: (comp: ParsedComponent, ctx: RenderContext, stack: string[]) => string;
}

export type NodeRenderer = (input: NodeRenderInput) => string;
