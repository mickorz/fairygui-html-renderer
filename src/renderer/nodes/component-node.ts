import type { NodeRenderInput } from "../types.js";
import { baseStyle, dataAttrs } from "../utils.js";
import { renderButtonNode } from "./button-node.js";
import { renderComboBoxNode } from "./combobox-node.js";
import { renderProgressNode } from "./progress-node.js";
import { renderSliderNode } from "./slider-node.js";
import { renderLabelNode } from "./label-node.js";
import { renderTreeNode } from "./tree-node.js";

// component 节点渲染：容器 <div> 递归渲染子场景（子节点 absolute 定位相对本容器）
// 扩展层分发：extention="Button" 的组件走 GButton 独立分支（button-node，语义包装/按钮特化集中地）

export function renderComponentNode(input: NodeRenderInput): string {
  // 扩展层分发：每种扩展类型独立分支文件（一类型一文件，见 CLAUDE.md 渲染器规则）
  const ext = input.node.childComp?.comp.extension;
  if (ext === "Button") return renderButtonNode(input);
  if (ext === "ComboBox") return renderComboBoxNode(input);
  if (ext === "ProgressBar") return renderProgressNode(input);
  if (ext === "Slider") return renderSliderNode(input);
  if (ext === "Label") return renderLabelNode(input);
  if (ext === "Tree") return renderTreeNode(input);
  return renderComponentCore(input);
}

/** 组件递归渲染主体（button-node 分支复用，避免再走分发死循环） */
export function renderComponentCore(input: NodeRenderInput): string {
  const { node, comp, ctx, geo, gearStyle, stack, unsupported, renderChildren } = input;
  const attrs = dataAttrs(node, comp.file);
  if (!node.childComp) {
    unsupported.push({ nodeId: node.id, reason: "component 子场景未构建" });
    return `<div ${attrs} class="fgui-node" style="${gearStyle}${baseStyle(geo, node)};border:1px dashed #ff4d4f"></div>`;
  }
  const child = node.childComp.comp;
  // 尺寸：节点未指定时用子组件自身设计尺寸
  if (!geo.size) geo.size = child.size;
  // 组件级 overflow：hidden 裁剪；scroll 可滚容器（N1：CSS overflow:auto，滚动条外观与 FairyGUI 不一致，接受）
  const clip = child.overflow === "hidden" ? ";overflow:hidden" : child.overflow === "scroll" ? ";overflow:auto" : "";
  // 嵌套容器：子节点 absolute 定位相对本容器（path/key 已由 buildScene 填充）
  // 跨包 component（pkg 属性）：子场景资源用目标包 ctx 渲染（同 list-node item.pkg 范式）
  const childCtx = node.childComp.pkg ? { pkg: node.childComp.pkg, toAssetUrl: ctx.toAssetUrl } : ctx;
  const inner = renderChildren(child, childCtx, [...stack, node.childComp.file]);
  return `<div ${attrs} class="fgui-node" style="${gearStyle}${baseStyle(geo, node)}${clip}">${inner}</div>`;
}
