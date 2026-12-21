import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SpineCollect } from "./types.js";

// Spine（loader3D）页面内运行时输出：vendor 的 spine-canvas 3.8 压缩源码 + 任务数据 + 启动脚本
// 仅在页面存在 loader3D 任务时由 html-renderer 调用；产物仍为单文件静态 HTML

const vendorFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "vendor", "spine-canvas-3.8.min.js");
let runtimeCache: string | null = null;
function spineRuntimeSource(): string {
  if (runtimeCache === null) runtimeCache = fs.readFileSync(vendorFile, "utf8");
  return runtimeCache;
}

/**
 * 页面内启动脚本：
 * 1. 加载图集贴图 → SkeletonJson → Skeleton
 * 2. 按 animation/skin/loop/playing/frame 语义播放（SpineLoader.OnChangeSpine 语义）
 * 3. 采样动画求内容包围盒扩展 canvas（FairyGUI 不裁剪 loader3D 溢出内容；节点盒 100x100 外还有火焰/光晕）
 * 4. 自绘 region 渲染（spine-canvas 3.8 的 canvas renderer 不处理 blendMode，additive 需要 globalCompositeOperation=lighter）
 */
const bootScript = `(function(){
  var DATA = window.__FGUI_SPINE__;
  if (!DATA || !DATA.jobs.length) return;
  var assetCache = {};
  function basename(p){ var i = p.lastIndexOf("/"); return i >= 0 ? p.slice(i + 1) : p; }
  function loadImages(pages){
    var names = Object.keys(pages);
    return Promise.all(names.map(function(n){
      return new Promise(function(resolve, reject){
        var img = new Image();
        img.onload = function(){ resolve(img); };
        img.onerror = function(){ reject(new Error("spine 贴图加载失败: " + pages[n])); };
        img.src = pages[n];
      });
    })).then(function(imgs){
      var map = {};
      names.forEach(function(n, i){ map[n] = imgs[i]; });
      return map;
    });
  }
  function loadAsset(key){
    if (assetCache[key]) return assetCache[key];
    var a = DATA.assets[key];
    assetCache[key] = loadImages(a.pages).then(function(images){
      var atlas = new spine.TextureAtlas(a.atlas, function(pagePath){
        var img = images[pagePath] || images[basename(pagePath)];
        if (!img) throw new Error("spine atlas 页未找到: " + pagePath);
        return new spine.canvas.CanvasTexture(img);
      });
      var json = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
      return { atlas: atlas, data: json.readSkeletonData(a.json) };
    });
    return assetCache[key];
  }
  function makeSkeleton(data, job){
    var skeleton = new spine.Skeleton(data);
    var skin = job.skin ? data.findSkin(job.skin) : data.defaultSkin;
    if (!skin && data.skins.length > 0) skin = data.skins[0];
    if (skin) { skeleton.setSkin(skin); skeleton.setSlotsToSetupPose(); }
    return skeleton;
  }
  // 采样动画各时刻 + 静态帧，求骨架世界坐标包围盒（loader3D 内容允许溢出节点盒）
  function computeBounds(data, job){
    var sk = makeSkeleton(data, job);
    var st = new spine.AnimationState(new spine.AnimationStateData(data));
    var anim = job.animation ? data.findAnimation(job.animation) : null;
    var entry = null;
    var times = [0];
    if (anim) {
      entry = st.setAnimation(0, job.animation, true);
      var dur = anim.duration;
      if (!job.playing) {
        times = [dur * job.frame / 100];
      } else if (dur > 0) {
        times = [];
        var n = Math.max(2, Math.min(24, Math.ceil(dur * 8)));
        for (var i = 0; i < n; i++) times.push(dur * i / n);
      }
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    var verts = spine.Utils.newFloatArray(16);
    for (var ti = 0; ti < times.length; ti++) {
      sk.setToSetupPose();
      if (entry) {
        entry.trackTime = times[ti];
        st.apply(sk);
      }
      sk.updateWorldTransform();
      var order = sk.drawOrder;
      for (var si = 0; si < order.length; si++) {
        var slot = order[si];
        if (!slot.bone.active) continue;
        var att = slot.getAttachment();
        if (!att) continue;
        var count = 0;
        if (att instanceof spine.RegionAttachment) {
          if (verts.length < 8) verts = spine.Utils.newFloatArray(8);
          att.computeWorldVertices(slot.bone, verts, 0, 2);
          count = 8;
        } else if (att instanceof spine.MeshAttachment) {
          var len = att.worldVerticesLength;
          if (verts.length < len) verts = spine.Utils.newFloatArray(len);
          att.computeWorldVertices(slot, 0, len, verts, 0, 2);
          count = len;
        }
        for (var vi = 0; vi + 1 < count; vi += 2) {
          var x = verts[vi], y = verts[vi + 1];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (!isFinite(minX)) return null;
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }
  // 自绘 region（同 spine-canvas drawImages 算法 + blendMode 映射 globalCompositeOperation）
  function drawImages(ctx, skeleton){
    var drawOrder = skeleton.drawOrder;
    for (var i = 0; i < drawOrder.length; i++) {
      var slot = drawOrder[i];
      if (!slot.bone.active) continue;
      var attachment = slot.getAttachment();
      if (!(attachment instanceof spine.RegionAttachment)) continue;
      var region = attachment.region;
      var image = region.texture.getImage();
      var skelColor = slot.bone.skeleton.color;
      var alpha = skelColor.a * slot.color.a * attachment.color.a;
      var bm = slot.data.blendMode;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = bm === spine.BlendMode.Additive ? "lighter"
        : bm === spine.BlendMode.Multiply ? "multiply"
        : bm === spine.BlendMode.Screen ? "screen" : "source-over";
      var bone = slot.bone;
      var w = region.width, h = region.height;
      ctx.transform(bone.a, bone.c, bone.b, bone.d, bone.worldX, bone.worldY);
      ctx.translate(attachment.offset[0], attachment.offset[1]);
      ctx.rotate(attachment.rotation * Math.PI / 180);
      var atlasScale = attachment.width / w;
      ctx.scale(atlasScale * attachment.scaleX, atlasScale * attachment.scaleY);
      ctx.translate(w / 2, h / 2);
      if (region.rotate) { var t = w; w = h; h = t; ctx.rotate(-Math.PI / 2); }
      ctx.scale(1, -1);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(image, region.x, region.y, w, h, 0, 0, w, h);
      ctx.restore();
    }
  }
  function start(job){
    loadAsset(job.asset).then(function(asset){
      var canvas = document.querySelector('canvas[data-fgui-spine="' + job.idx + '"]');
      if (!canvas) return;
      var data = asset.data;
      var skeleton = makeSkeleton(data, job);
      var state = new spine.AnimationState(new spine.AnimationStateData(data));
      var entry = null;
      if (job.animation) {
        var anim = data.findAnimation(job.animation);
        if (anim) {
          entry = state.setAnimation(0, job.animation, job.loop);
          if (!job.playing) {
            entry.timeScale = 0;
            entry.trackTime = (entry.animationEnd - entry.animationStart) * (job.frame / 100);
          }
        }
      }
      // 内容包围盒 → 画布扩展（含节点盒本身），溢出内容不被裁掉
      var padL = 0, padT = 0, cssW = job.w, cssH = job.h;
      var bounds = computeBounds(data, job);
      if (bounds) {
        var ox = job.nx + job.sx * job.ax, oy = job.ny + job.sy * job.ay;
        var lx0 = ox + job.sx * bounds.minX, lx1 = ox + job.sx * bounds.maxX;
        var ly0 = oy - job.sy * bounds.maxY, ly1 = oy - job.sy * bounds.minY;
        lx0 = Math.max(lx0, -2048); ly0 = Math.max(ly0, -2048);
        lx1 = Math.min(lx1, 4096); ly1 = Math.min(ly1, 4096);
        padL = Math.floor(Math.min(0, lx0));
        padT = Math.floor(Math.min(0, ly0));
        cssW = Math.ceil(Math.max(job.w, lx1)) - padL;
        cssH = Math.ceil(Math.max(job.h, ly1)) - padT;
      }
      var baseLeft = parseFloat(canvas.style.left) || 0;
      var baseTop = parseFloat(canvas.style.top) || 0;
      canvas.style.left = (baseLeft + padL) + "px";
      canvas.style.top = (baseTop + padT) + "px";
      canvas.style.width = cssW + "px";
      canvas.style.height = cssH + "px";
      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(cssW * dpr));
      canvas.height = Math.max(1, Math.round(cssH * dpr));
      var ctx = canvas.getContext("2d");
      var renderer = job.tri ? new spine.canvas.SkeletonRenderer(ctx) : null;
      if (renderer) renderer.triangleRendering = true;
      function draw(){
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.translate(job.nx + job.sx * job.ax - padL, job.ny + job.sy * job.ay - padT);
        ctx.scale(job.sx, -job.sy);
        if (renderer) renderer.draw(skeleton);
        else drawImages(ctx, skeleton);
      }
      function frame(dt){
        state.update(dt);
        state.apply(skeleton);
        skeleton.updateWorldTransform();
        draw();
      }
      frame(0);
      if (entry && job.playing) {
        var last = performance.now();
        function tick(now){
          var dt = Math.min((now - last) / 1000, 0.1);
          last = now;
          frame(dt);
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }
    }).catch(function(err){
      if (window.console) console.error("[fgui-spine] " + (err && err.message ? err.message : err));
    });
  }
  DATA.jobs.forEach(start);
})();`;

/** 生成注入页面尾部的 <script> 块（数据 + 运行时 + 启动脚本；无任务返回空串） */
export function spineScriptsHtml(spines: SpineCollect): string {
  if (!spines.jobs.length) return "";
  const assets: Record<string, unknown> = {};
  for (const [key, a] of spines.assets) assets[key] = a;
  // 内嵌 JSON 需防 </script> 截断
  const payload = JSON.stringify({ assets, jobs: spines.jobs }).replace(/</g, "\\u003c");
  return `<script>window.__FGUI_SPINE__=${payload};</script>
<script>${spineRuntimeSource()}</script>
<script>${bootScript}</script>`;
}
