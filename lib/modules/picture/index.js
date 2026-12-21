import fs from "node:fs/promises";
import path from "node:path";
import { ResPath } from "../../dir.js";
import { request as requestUtil } from "../../utils/index.js";
import { pexels } from "./pexels.js";
import { safebooru } from "./safebooru.js";

const GALLERY_DIR = path.join(ResPath, "img", "gallery");
const IMG_RE = /\.(jpe?g|png|webp|gif)$/i;
const DOWNLOAD_TIMEOUT = 12000;

/** 本地图库：随机取 resources/img/gallery 下的一张图，目录为空则返回空串 */
export async function localGallery() {
  try {
    const files = (await fs.readdir(GALLERY_DIR)).filter(f => IMG_RE.test(f));
    if (!files.length) return "";
    const pick = files[Math.floor(Math.random() * files.length)];
    return segment.image(path.join(GALLERY_DIR, pick));
  } catch {
    return "";
  }
}

/** 自己下载图片为 Buffer（带超时），绕开适配器拉 URL 的慢路径 */
async function fetchBuffer(url, timeout = DOWNLOAD_TIMEOUT) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** 多源随机：打乱顺序逐个尝试，第一个成功的即返回；全失败返回空串 */
async function pickSource(sources) {
  const order = [...sources].sort(() => Math.random() - 0.5);
  for (const fn of order) {
    const r = await fn();
    if (r) return r;
  }
  return "";
}

/** 直连图源：优先自取 Buffer 发本地图（避免适配器拉 URL 的慢路径与微信端二次下载失败），失败回退为 URL */
async function directImage(url, name) {
  const buf = await fetchBuffer(url);
  return buf ? segment.image(buf, name) : segment.image(url, name);
}

/** 简单校验 Buffer 是否为常见图片格式（JPEG/PNG/WebP/GIF），防接口偶发返回错误页 */
function isImageBuffer(buf) {
  if (!buf || buf.length < 12) return false;
  const head = buf.subarray(0, 4);
  return (
    (head[0] === 0xff && head[1] === 0xd8) || // JPEG
    head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) || // PNG
    buf.subarray(0, 4).toString() === "RIFF" || // WebP
    buf.subarray(0, 3).toString() === "GIF" // GIF
  );
}

/** yujn 白丝：接口为 302 跳转到图床，微信端无法直接下载该 URL，必须自取图片内容 */
async function yujnBaisi() {
  try {
    const buf = await fetchBuffer("https://api.yujn.cn/api/baisi.php");
    return isImageBuffer(buf) ? segment.image(buf, "baisi.jpg") : "";
  } catch {
    return "";
  }
}

/** Pixiv（lolicon）：r18=0 + keyword，优先小图并自行下载，失败返回空串 */
async function pixiv(keyword) {
  try {
    const data = await requestUtil.get(
      `https://api.lolicon.app/setu/v2?r18=0&num=5&keyword=${encodeURIComponent(keyword)}`
    );
    const list = data?.data || [];
    if (!list.length) return "";
    const small = list.filter(d => d.width && d.width <= 1500);
    const pool = small.length ? small : list;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const url = pick?.urls?.original;
    if (!url) return "";
    const buf = await fetchBuffer(url);
    if (!buf) return "";
    const ext = (url.split(".").pop() || "png").split("?")[0];
    return segment.image(buf, `pixiv.${ext}`);
  } catch {
    return "";
  }
}

/** suyanw 真人 cos（原图源，作为混合候选） */
async function suyanwCos() {
  try {
    const data = await requestUtil.get("https://api.suyanw.cn/api/cos.php?type=json");
    const url = data?.text?.replace(/\\/g, "/");
    return url ? segment.image(url, "cos.jpg") : "";
  } catch {
    return "";
  }
}

/** suyanw 真人腿（原图源，作为混合候选） */
async function suyanwMeitui() {
  try {
    const data = await requestUtil.get("https://api.suyanw.cn/api/meitui.php?type=json");
    const url = data?.text?.replace(/\\/g, "/");
    return url ? segment.image(url, "meitui.jpg") : "";
  } catch {
    return "";
  }
}

export const apiHandlers = [
  {
    name: "jk",
    reg: "jk(?:制服)?",
    nsfw: true,
    fnc: () => directImage("https://api.suyanw.cn/api/jk.php", "jk.jpg")
  },
  {
    name: "黑丝",
    reg: "黑丝",
    nsfw: true,
    fnc: async () => [
      "唉嗨害，黑丝来咯",
      await directImage("https://api.suyanw.cn/api/hs.php", "heisi.jpg")
    ]
  },
  {
    name: "白丝",
    reg: "白丝",
    nsfw: true,
    fnc: async () => {
      const img = await pickSource([
        yujnBaisi,
        () => pixiv("白丝"),
        () => safebooru("white_thighhighs")
      ]);
      return img ? ["白丝来咯~", img] : "";
    }
  },
  {
    name: "cos",
    reg: "cos",
    nsfw: true,
    fnc: () => pickSource([
      () => safebooru("cosplay"),
      () => pixiv("cosplay"),
      () => suyanwCos()
    ])
  },
  {
    name: "看看腿",
    reg: "腿子?",
    nsfw: true,
    fnc: async () => {
      const img = await pickSource([
        () => pixiv("thighhighs"),
        () => safebooru("thighhighs"),
        () => suyanwMeitui()
      ]);
      return img ? ["看吧涩批！", img] : "";
    }
  },
  {
    name: "写真",
    reg: "写真",
    fnc: () => pexels("写真")
  },
  {
    name: "街拍",
    reg: "街拍",
    fnc: () => pexels("街拍")
  },
  {
    name: "穿搭",
    reg: "穿搭",
    fnc: () => pexels("穿搭")
  },
  {
    name: "本地图库",
    reg: "本地|图库",
    fnc: () => localGallery()
  }
];
