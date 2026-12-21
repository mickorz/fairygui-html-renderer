import fs from "node:fs";
import path from "node:path";
import type { NodeRenderInput } from "../types.js";
import { baseStyle, dataAttrs } from "../utils.js";

// loader3D 节点渲染：Spine 骨骼动画（GLoader3D）
// 页面内嵌 spine-canvas 3.8 运行时（spine-runtime.ts 统一输出），这里只输出 <canvas> 占位与播放任务；
// 布局/对齐/fill 缩放按 GLoader3D.UpdateLayout 语义计算（OpenFairy SDK 源码核实）

const jsonTextCache = new Map<string, string>();

function readText(file: string): string {
  const key = path.normalize(file);
  let t = jsonTextCache.get(key);
  if (t === undefined) {
    t = fs.readFileSync(key, "utf8");
    jsonTextCache.set(key, t);
  }
  return t;
}

export function renderLoader3DNode(input: NodeRenderInput): string {
  const { node, comp, ctx, geo, gearStyle, unsupported, spines } = input;
  const attrs = dataAttrs(node, comp.file);
  const res = node.spineRes;
  if (!res) {
    const style = [
      `${gearStyle}${baseStyle(geo, node)}`,
      "background:rgba(255,255,255,.08)",
      "border:1px solid #666",
      "display:flex;align-items:center;justify-content:center;color:#999;font-size:11px",
    ];
    if (node.attrs.url) {
      unsupported.push({ nodeId: node.id, reason: `loader3D url=${node.attrs.url} 未解析为 spine 资源` });
    }
    return `<div ${attrs} class="fgui-node" style="${style.join(";")}">Spine</div>`;
  }

  // ---- 布局（对齐 GLoader3D.UpdateLayout）----
  const sourceW = res.width || 100;
  const sourceH = res.height || 100;
  const autoSize = node.attrs.autoSize === "true";
  const W = autoSize ? sourceW : geo.size?.[0] ?? sourceW;
  const H = autoSize ? sourceH : geo.size?.[1] ?? sourceH;
  if (autoSize || !geo.size) geo.size = [W, H];

  let sx = 1;
  let sy = 1;
  const fill = node.attrs.fill ?? "none";
  if (fill !== "none") {
    sx = W / sourceW;
    sy = H / sourceH;
    if (fill === "scaleMatchHeight") sx = sy;
    else if (fill === "scaleMatchWidth") sy = sx;
    else if (fill === "scale") sx = sy = Math.min(sx, sy);
    else if (fill === "scaleNoBorder") sx = sy = Math.max(sx, sy);
    if (node.attrs.shrinkOnly === "true") {
      if (sx > 1) sx = 1;
      if (sy > 1) sy = 1;
    }
  }
  const contentW = sourceW * sx;
  const contentH = sourceH * sy;
  const align = node.attrs.align ?? "left";
  const vAlign = node.attrs.vAlign ?? node.attrs.verticalAlign ?? "top";
  const nx = align === "center" ? (W - contentW) / 2 : align === "right" ? W - contentW : 0;
  const ny = vAlign === "middle" ? (H - contentH) / 2 : vAlign === "bottom" ? H - contentH : 0;

  // ---- 资产登记（json/atlas 内联；贴图走 toAssetUrl）----
  const key = path.normalize(res.jsonFile);
  if (!spines.assets.has(key)) {
    const json = readText(res.jsonFile);
    const atlas = readText(res.atlasFile);
    const pages: Record<string, string> = {};
    for (const p of res.pages) pages[p.name] = ctx.toAssetUrl(p.file);
    spines.assets.set(key, { json, atlas, pages });
  }
  const cover = spines.assets.get(key)!;
  const tri = /"type"\s*:\s*"(mesh|linkedmesh)"/.test(cover.json);

  const idx = spines.jobs.length;
  spines.jobs.push({
    idx,
    asset: key,
    animation: node.attrs.animation ?? "",
    skin: node.attrs.skin ?? "",
    loop: node.attrs.loop === "true",
    playing: node.attrs.playing !== "false",
    frame: Number(node.attrs.frame ?? 0) || 0,
    w: W,
    h: H,
    sx,
    sy,
    nx,
    ny,
    ax: res.anchor[0],
    ay: res.anchor[1],
    tri,
  });

  return `<canvas ${attrs} data-fgui-spine="${idx}" class="fgui-node" width="${Math.round(W)}" height="${Math.round(H)}" style="${gearStyle}${baseStyle(geo, node)}"></canvas>`;
}
