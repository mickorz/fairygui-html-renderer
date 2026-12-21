import { readFileSync } from "node:fs";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";

// FairyGUI package.xml 解析：建立资源 id 索引（原版编辑器格式，CC-Default 为准）

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseAttributeValue: false,
});

export interface ImageResource {
  kind: "image";
  id: string;
  name: string;
  /** 包内相对目录（如 /images/） */
  path: string;
  /** 物理文件路径（绝对） */
  file: string;
  width?: number;
  height?: number;
  /** 九宫格 "x,y,w,h"（P1 用于 border-image） */
  scale9grid?: string;
  /** 缩放模式：9grid / tile 等 */
  scale?: string;
}

export interface ComponentResource {
  kind: "component";
  id: string;
  name: string;
  path: string;
  file: string;
  exported: boolean;
}

export interface OtherResource {
  kind: "other";
  type: string;
  id: string;
  name: string;
  file: string;
  path: string;
  /** font 专用：图集变体 BMFont 的图集 image 资源 id（package.xml texture 属性） */
  texture?: string;
  /** spine 专用：依赖资源 id 列表（atlas / png 的 id，逗号分隔） */
  require?: string;
  /** spine 专用：骨架锚点 "x,y"（骨架原点在内容框中的位置） */
  anchor?: string;
  /** spine 专用：内容源尺寸（宽度） */
  width?: number;
  /** spine 专用：内容源尺寸（高度） */
  height?: number;
  /** spine 专用：预乘 alpha 标记 */
  pma?: boolean;
}

export type Resource = ImageResource | ComponentResource | OtherResource;

export interface FairyPackage {
  dir: string;
  id: string;
  resources: Resource[];
  byId(id: string): Resource | undefined;
}

export function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

/** 解析 package.xml，pkgDir 为包所在目录（含 package.xml） */
export function loadPackage(pkgDir: string): FairyPackage {
  const doc = parser.parse(readFileSync(path.join(pkgDir, "package.xml"), "utf8"));
  const desc = doc.packageDescription;
  if (!desc) throw new Error(`${pkgDir}/package.xml 缺少 packageDescription 根节点`);

  const resources: Resource[] = [];
  // resources 下按标签名分组：image / component / movieclip / font / jta 等
  const group = desc.resources ?? {};
  for (const [tag, list] of Object.entries(group)) {
    for (const e of asArray<Record<string, string>>(list as Record<string, string>)) {
      const file = path.join(pkgDir, String(e.path ?? "/").replace(/^\/+/, ""), e.name);
      if (tag === "image") {
        resources.push({
          kind: "image",
          id: e.id,
          name: e.name,
          path: e.path ?? "/",
          file,
          width: e.width !== undefined ? Number(e.width) : undefined,
          height: e.height !== undefined ? Number(e.height) : undefined,
          scale9grid: e.scale9grid,
          scale: e.scale,
        });
      } else if (tag === "component") {
        resources.push({ kind: "component", id: e.id, name: e.name, path: e.path ?? "/", file, exported: e.exported === "true" });
      } else {
        resources.push({
          kind: "other",
          type: tag,
          id: e.id,
          name: e.name,
          path: e.path ?? "/",
          file,
          texture: e.texture,
          require: e.require,
          anchor: e.anchor,
          width: e.width !== undefined ? Number(e.width) : undefined,
          height: e.height !== undefined ? Number(e.height) : undefined,
          pma: e.pma === "true",
        });
      }
    }
  }

  const index = new Map(resources.map((r) => [r.id, r]));
  return { dir: pkgDir, id: desc.id, resources, byId: (id) => index.get(id) };
}

/** 按组件 XML 文件路径反查其在包内的资源 id（唯一键构建用）；未登记返回 undefined */
export function resourceIdOf(pkg: FairyPackage, xmlFile: string): string | undefined {
  const norm = path.normalize(xmlFile);
  return pkg.resources.find((r) => path.normalize(r.file) === norm)?.id;
}
