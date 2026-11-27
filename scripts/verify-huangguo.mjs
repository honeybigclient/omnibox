/**
 * 本地验证 /huangguo 适配层。
 *
 * 不依赖 Cloudflare，也不访问真实上游：
 *   - fetch 被替换成小型内存上游（原生黄果 JSON 接口 + 两个 MacCMS 站）；
 *   - 覆盖 ac=list、ac=videolist、ac=detail&ids=12527、?ac=upstreams；
 *   - 覆盖 522、超时、非 JSON、熔断、鉴权、图片代理。
 *
 * 运行：node scripts/verify-huangguo.mjs
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { onRequest } from "../functions/huangguo/[[path]].js";

// 与上游一致的封面密钥：用来造一张"真加密"的 PNG，验证本地解密分支。
const COVER_KEY = "f5d965df75336270";
const COVER_IV = "97b60394abc2fbe1";

// 与适配层 DEFAULT_PROXY_SECRET 一致：代理地址现在要签名，测试里手动补上。
const PROXY_SECRET = "omnibox-huangguo-proxy-v1";

function signProxySrc(src) {
  return crypto
    .createHmac("sha256", PROXY_SECRET)
    .update(src)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .slice(0, 16);
}

function encryptedCover() {
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6,
  ]);
  const cipher = crypto.createCipheriv(
    "aes-128-cbc",
    Buffer.from(COVER_KEY),
    Buffer.from(COVER_IV)
  );
  return new Uint8Array(Buffer.concat([cipher.update(png), cipher.final()]));
}

const SPIDER_JS_URL =
  "https://cdn.jsdelivr.net/gh/SikROo/huangguo-spider@latest/huangguo_web_spider.js";
const SOURCES_JSON_URL =
  "https://cdn.jsdelivr.net/gh/SikROo/huangguo-spider@latest/all_sources_config.json";

const SPIDER = `
const API = 'https://native.test';
const SITE = 'https://site.test';
const HG_SECRET = 'test-secret-123';
const HG_ORIGIN = 'https://test-origin.example';
const HG_REFERER = 'https://test-origin.example/app/';
const CATEGORIES = [
  { type_id: 'ai-duanju', type_name: 'AI短剧' },
  // { type_id: 'ai-huanlian', type_name: '换脸专区' },
  { type_id: 'rank:hot', type_name: '热播榜' }
];
`;

const CONFIG = JSON.stringify({
  sites: [
    { key: "huangguo_web", name: "黄果短剧", type: 3, api: "spider.js" },
    {
      key: "alpha",
      name: "Alpha 资源",
      type: 1,
      api: "https://alpha.test/api.php/provide/vod/",
      searchable: 1,
    },
    {
      key: "beta",
      name: "Beta JSON",
      type: 1,
      api: "https://beta.test/api/json.php",
      searchable: 1,
    },
  ],
});

const nativeList = {
  list: [
    {
      vod_id: 12527,
      vod_name: "测试短剧",
      vod_pic: "https://img.test/cover.jpg",
      vod_remarks: "全2集",
      type_name: "AI短剧",
      vod_year: "2026",
      vod_area: "内地",
      vod_score: "8.8",
    },
  ],
  pagecount: 3,
};

const nativeSearch = {
  list: [
    {
      vod_id: 12527,
      vod_name: "测试短剧",
      vod_pic: "https://img.test/cover.jpg",
      vod_remarks: "全2集",
      type_name: "AI短剧",
    },
  ],
};

const nativeDetail = {
  list: [
    {
      vod_id: 12527,
      vod_name: "测试短剧",
      vod_pic: "https://img.test/cover.jpg",
      vod_remarks: "全2集",
      type_name: "AI短剧",
      episodes: [
        { ep: 1, title: "第1集", url: "https://cdn.test/1.m3u8" },
        { ep: 2, title: "第2集", url: "https://cdn.test/2.m3u8" },
      ],
    },
  ],
};

// 详情里的剧集是网页地址，适配层应生成 /huangguo/play 惰性地址。
const nativeLazyDetail = {
  list: [
    {
      vod_id: 12600,
      vod_name: "惰性解析测试",
      vod_pic: "https://img.test/cover.jpg",
      vod_remarks: "全2集",
      type_name: "AI短剧",
      episodes: [
        { ep: 1, title: "第1集", url: "https://site.test/video/12600/ep-1/" },
        { ep: 2, title: "第2集", url: "https://site.test/video/12600/ep-2/" },
      ],
    },
  ],
};

// Worker /api/play 返回空时，应回退到源站页面里的 videoInitialData。
const nativePageFallbackDetail = {
  list: [
    {
      vod_id: 12700,
      vod_name: "页面兜底测试",
      vod_pic: "https://img.test/cover.jpg",
      vod_remarks: "全2集",
      type_name: "AI短剧",
      episodes: [
        { ep: 1, title: "第1集", url: "https://site.test/video/12700/" },
        { ep: 2, title: "第2集", url: "https://site.test/video/12700/ep-2/" },
      ],
    },
  ],
};

// 模拟 Worker 的真实缺陷：数字 id 时页面兜底失败，传剧集页地址时才成功。
const nativeWorkerPageBugDetail = {
  list: [
    {
      vod_id: 12900,
      vod_name: "Worker 页面兜底测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [
        { ep: 1, title: "第1集", url: "https://site.test/video/12900/ep-1/" },
      ],
    },
  ],
};

// 所有播放兜底都失败：502 应带 attempts，说明每一步失败原因。
const nativeNoMediaDetail = {
  list: [
    {
      vod_id: 12800,
      vod_name: "无片源测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [
        { ep: 1, title: "第1集", url: "https://site.test/video/12800/ep-1/" },
      ],
    },
  ],
};

// 旧站完全失败，但别的上游有同名剧：应自动切换到该上游。
const nativeFailoverDetail = {
  list: [
    {
      vod_id: 13000,
      vod_name: "测试短剧 Alpha",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [{ ep: 1, title: "第1集", url: "https://site.test/video/13000/ep-1/" }],
    },
  ],
};

// 上游把播放地址塞进嵌套字段（data.play_url）：深度搜索也要认出来。
const nativeDeepDetail = {
  list: [
    {
      vod_id: 13100,
      vod_name: "深层字段测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [{ ep: 1, title: "第1集", url: "https://site.test/video/13100/ep-1/" }],
    },
  ],
};

// 刚更新、上游还没生成播放地址：应报 media_pending，而不是笼统的 no_playable。
const nativePendingDetail = {
  list: [
    {
      vod_id: 13200,
      vod_name: "待转码测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [{ ep: 1, title: "第1集", url: "https://site.test/video/13200/ep-1/" }],
    },
  ],
};

// 老剧需要先拿会话 cookie 才肯给播放地址。
const nativeCookieDetail = {
  list: [
    {
      vod_id: 13300,
      vod_name: "老剧 Cookie 测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [{ ep: 1, title: "第1集", url: "https://site.test/video/13300/ep-1/" }],
    },
  ],
};

// 主站接口 404 时，应自动换到镜像线路。
const nativeMirrorDetail = {
  list: [
    {
      vod_id: 13400,
      vod_name: "镜像线路测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [{ ep: 1, title: "第1集", url: "https://site.test/video/13400/ep-1/" }],
    },
  ],
};

// 详情存在但 episodes 为空：应明确报 no_playable，而不是“没有找到内容”。
const nativeEmptyDetail = {
  list: [
    {
      vod_id: 99999,
      vod_name: "空剧集测试",
      vod_pic: "https://img.test/cover.jpg",
      episodes: [],
    },
  ],
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function slowResponse(init) {
  return new Promise((resolve, reject) => {
    const signal = init && init.signal;
    if (!signal) return;
    signal.addEventListener(
      "abort",
      () => {
        const error = new Error("The operation was aborted");
        error.name = "AbortError";
        reject(error);
      },
      { once: true }
    );
  });
}

const capture = { playHeaders: null };

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const parsed = new URL(url);

  if (url === SPIDER_JS_URL) return new Response(SPIDER, { status: 200 });
  if (url === SOURCES_JSON_URL) return new Response(CONFIG, { status: 200 });

  if (parsed.hostname === "img.test") {
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "Content-Type": "image/png" },
    });
  }

  if (parsed.hostname === "slow.test") {
    return slowResponse(init);
  }

  // 播放代理测试：cdn.test 带 ACAO（可直接连），nocors.test 没有（必须走代理）。
  if (parsed.hostname === "cdn.test") {
    if (parsed.pathname === "/play.m3u8") {
      return new Response(
        [
          "#EXTM3U",
          "#EXT-X-VERSION:3",
          '#EXT-X-KEY:METHOD=AES-128,URI="/enkey?x=1"',
          '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="cn",URI="/audio.m3u8"',
          "#EXTINF:5.0,",
          "/seg/1.ts",
          "#EXTINF:5.0,",
          "https://nocors.test/2.ts",
          "#EXT-X-ENDLIST",
          "",
        ].join("\n"),
        {
          status: 200,
          headers: {
            "Content-Type": "application/vnd.apple.mpegurl",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }
    if (parsed.pathname === "/audio.m3u8") {
      return new Response("#EXTM3U\n#EXTINF:5,\n/seg/a.ts\n", {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }
    if (parsed.pathname === "/empty.ts") {
      // 模拟 key/分片尚未就绪：200 但空 body。
      return new Response(null, {
        status: 200,
        headers: { "Content-Type": "video/mp2t", "Content-Length": "0" },
      });
    }
    if (parsed.pathname === "/cover.bin") {
      // 模拟真实的加密封面：AES-128-CBC，解出来是 PNG。
      return new Response(encryptedCover(), {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    return new Response(new Uint8Array([0, 1, 2, 3]), {
      status: 200,
      headers: {
        "Content-Type": "video/mp2t",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  // 镜像线路：主站 site.test 上 13400 返回 404，镜像才有数据。
  if (parsed.hostname === "mirror.test") {
    if (parsed.pathname === "/api/videos/13400/play") {
      return json({ data: { duration: 200, video_url: "https://cdn.test/mirror.m3u8" } });
    }
    return json({ code: 0, msg: "not found" }, 404);
  }

  if (parsed.hostname === "nocors.test") {
    return new Response(new Uint8Array([0, 1, 2, 3]), {
      status: 200,
      headers: { "Content-Type": "video/mp2t" },
    });
  }

  if (parsed.hostname === "parsebad.test") {
    return new Response("<html><body>not json</body></html>", {
      status: 200,
      headers: { "Content-Type": "text/html" },
    });
  }

  if (parsed.hostname === "broken.test") {
    return new Response("upstream unavailable", { status: 522 });
  }

  if (parsed.hostname === "failnative.test") {
    return new Response("origin down", { status: 522 });
  }

  if (parsed.hostname === "huangguo.me") {
    if (parsed.pathname === "/search/") {
      // 只对"测试短剧"这个精确剧名返回结果，其他搜索保持空结果。
      if (parsed.searchParams.get("q") === "测试短剧") {
        return new Response('<a href="/detail/testplaylet/">测试短剧</a>', {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      return new Response("<html>no result</html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    if (parsed.pathname === "/detail/testplaylet/") {
      return new Response(
        '<title>测试短剧 - 黄果短剧</title>' +
          '<a href="/play/testplaylet/">播放</a>' +
          '<a href="/play/testplaylet/101/">第1集</a>' +
          '<a href="/play/testplaylet/102/">第2集</a>',
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }
    if (parsed.pathname === "/api/playlet/chapter/detail") {
      const chapterId = parsed.searchParams.get("chapterId");
      const map = { "101": 1, "102": 2 };
      return json({
        code: 1,
        data: {
          currentEpisode: map[chapterId] || 0,
          videoUrl: map[chapterId] ? `v3/ep${map[chapterId]}.m3u8` : "",
          needUnlock: false,
          canWatch: true,
        },
      });
    }
    if (parsed.pathname === "/h5/m3u8/test.m3u8") {
      return new Response(
        '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="/enkey?x=1"\n#EXTINF:5,\n/seg/1.ts\n',
        {
          status: 200,
          headers: { "Content-Type": "application/vnd.apple.mpegurl" },
        }
      );
    }
    return new Response("not found", { status: 404 });
  }

  if (parsed.hostname === "site.test") {
    // 新版取址接口：streams.main + cdn 鉴权头
    if (
      parsed.pathname === "/api/videos/13600/episodes/1/playback" ||
      parsed.pathname === "/api/videos/13600/episodes/2/playback"
    ) {
      const ep = parsed.pathname.includes("/episodes/2/") ? 2 : 1;
      return json({
        code: 1,
        data: {
          id: "13600",
          ep,
          streams: {
            main: `https://cdn.test/auth-play-${ep}.m3u8?auth_key=abc&via=dx`,
          },
          cdn: {
            m3u8Enabled: true,
            authKey: "x-cdn-auth",
            authValue: "4aae16c3b20e",
          },
        },
      });
    }
    if (parsed.pathname === "/video/13300/") {
      return new Response("<html>player</html>", {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": "hg_session=abc123; Path=/; HttpOnly",
        },
      });
    }
    if (parsed.pathname === "/video/12700/ep-2/") {
      return new Response(
        '<script id="videoInitialData">{"epPlaySrcs":{"2":"https:\\/\\/cdn.test\\/from-page.m3u8"}}</script>',
        { status: 200, headers: { "Content-Type": "text/html" } }
      );
    }
    if (parsed.pathname.startsWith("/api/videos/")) {
      // 13400 在主站 404，用来验证镜像换线。
      if (parsed.pathname.includes("13400")) {
        return json({ code: 0, msg: "not found" }, 404);
      }
      // 13200 模拟"有 duration、没有 video_url"的新更新剧集。
      if (parsed.pathname.includes("13200")) {
        return json({ data: { duration: 360, video_url: "" } });
      }
      // 13300 模拟老剧：没有会话 cookie 就不给地址。
      if (parsed.pathname.includes("13300")) {
        const cookie = String((init.headers && init.headers.Cookie) || "");
        return json({
          data: {
            video_url: cookie.includes("hg_session") ? "https://cdn.test/cookie.m3u8" : "",
          },
        });
      }
      return json({ data: { video_url: "" } });
    }
    return new Response("not found", { status: 404 });
  }

  if (parsed.hostname === "api.opensubtitles.com") {
    if (parsed.pathname === "/api/v1/subtitles") {
      return json({
        data: [
          {
            attributes: {
              language: "zh-cn",
              release: "Interstellar.2014.1080p",
              download_count: 4321,
              format: "srt",
              files: [{ file_id: 123456, file_name: "interstellar.zh.srt" }],
            },
          },
        ],
      });
    }
    if (parsed.pathname === "/api/v1/download") {
      return json({ link: "https://dl.test/zh.srt", language: "zh-cn" });
    }
    return json({}, 404);
  }

  if (parsed.hostname === "dl.test") {
    return new Response(
      "1\n00:00:01,000 --> 00:00:03,000\n你好，世界\n\n2\n00:00:04,000 --> 00:00:06,000\nHello again\n",
      { status: 200, headers: { "Content-Type": "application/octet-stream" } }
    );
  }

  if (parsed.hostname === "api.deepseek.com") {
    const body = JSON.parse(String(init.body || "{}"));
    const last = String(
      (body.messages && body.messages[body.messages.length - 1]?.content) || ""
    );
    const lines = last.split("\n").filter(Boolean);
    const items = lines.map((line, index) => {
      const text = line.replace(/^\d+\.\s*/, "");
      return { i: index + 1, t: `译:${text}` };
    });
    return json({
      choices: [{ message: { content: JSON.stringify(items) } }],
    });
  }

  if (parsed.hostname === "native.test") {
    // Worker 的封面解密代理。
    if (parsed.pathname === "/media") {
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    }
    if (parsed.pathname.startsWith("/api/category/")) return json(nativeList);
    if (parsed.pathname.startsWith("/api/search/")) return json(nativeSearch);
    if (parsed.pathname === "/api/detail/12527") return json(nativeDetail);
    if (parsed.pathname === "/api/detail/12600") return json(nativeLazyDetail);
    if (parsed.pathname === "/api/detail/12700") return json(nativePageFallbackDetail);
    if (parsed.pathname === "/api/detail/12800") return json(nativeNoMediaDetail);
    if (parsed.pathname === "/api/detail/12900") return json(nativeWorkerPageBugDetail);
    if (parsed.pathname === "/api/detail/13000") return json(nativeFailoverDetail);
    if (parsed.pathname === "/api/detail/13100") return json(nativeDeepDetail);
    if (parsed.pathname === "/api/detail/13200") return json(nativePendingDetail);
    if (parsed.pathname === "/api/detail/13300") return json(nativeCookieDetail);
    if (parsed.pathname === "/api/detail/13400") return json(nativeMirrorDetail);
    if (parsed.pathname === "/api/detail/99999") return json(nativeEmptyDetail);
    if (parsed.pathname === "/api/play") {
      capture.playHeaders = init.headers || {};
      const target = String(parsed.searchParams.get("url") || "");
      if (
        target.includes("12700") ||
        target.includes("12800") ||
        target.includes("13000") ||
        target.includes("13200") ||
        target.includes("13300") ||
        target.includes("13400") ||
        target.includes("13600")
      ) {
        return json({ url: "", proxy: "" });
      }
      // 模拟字段改名：地址藏在 data.play_url 里。
      if (target.includes("13100")) {
        return json({ data: { play_url: "https://cdn.test/deep.m3u8" } });
      }
      // 只传数字 id 时模拟 Worker 页面兜底失败；传真实剧集页地址时成功。
      if (target === "12900") return json({ url: "", proxy: "" });
      if (target.includes("12900")) {
        return json({ url: "https://cdn.test/from-page-12900.m3u8" });
      }
      return json({ url: "https://cdn.test/play.m3u8" });
    }
    return new Response("not found", { status: 404 });
  }

  if (parsed.hostname === "alpha.test") {
    if (parsed.searchParams.get("ac") === "list") {
      return json({
        code: 1,
        msg: "数据列表",
        class: [{ type_id: "1", type_name: "电影" }],
        list: [],
      });
    }
    if (parsed.searchParams.get("ac") === "videolist") {
      const keyword = parsed.searchParams.get("wd");
      if (keyword) {
        return json({
          code: 1,
          msg: "数据列表",
          list: [
            {
              vod_id: 9001,
              vod_name: "测试短剧 Alpha",
              vod_pic: "https://img.test/alpha.jpg",
              type_name: "电影",
            },
          ],
        });
      }
      return json({
        code: 1,
        msg: "数据列表",
        page: 1,
        pagecount: 2,
        list: [
          {
            vod_id: 9001,
            vod_name: "测试短剧 Alpha",
            vod_pic: "https://img.test/alpha.jpg",
            type_name: "电影",
          },
        ],
      });
    }
    if (parsed.searchParams.get("ac") === "detail") {
      if (parsed.searchParams.get("ids") === "9001") {
        return json({
          code: 1,
          msg: "数据列表",
          list: [
            {
              vod_id: 9001,
              vod_name: "测试短剧 Alpha",
              vod_pic: "https://img.test/alpha.jpg",
              type_name: "电影",
              vod_play_from: "alpha",
              vod_play_url: "第1集$https://alpha.test/1.m3u8#第2集$https://alpha.test/2.m3u8",
            },
          ],
        });
      }
      return json({ code: 1, msg: "数据列表", list: [] });
    }
    return json({ code: 1, msg: "数据列表", list: [] });
  }

  if (parsed.hostname === "beta.test") {
    if (parsed.searchParams.get("ac") === "list") {
      return json({
        code: 1,
        msg: "数据列表",
        list: [{ vod_id: 8001, vod_name: "测试短剧 Beta", type_id: 2, type_name: "剧集" }],
        pagecount: 1,
      });
    }
    if (parsed.searchParams.get("ac") === "videolist") {
      return json({
        code: 1,
        msg: "数据列表",
        page: 1,
        pagecount: 1,
        list: [
          {
            vod_id: 8001,
            vod_name: "测试短剧 Beta",
            vod_pic: "/upload/beta.jpg",
            type_name: "剧集",
          },
        ],
      });
    }
    if (parsed.searchParams.get("ac") === "detail") {
      return json({
        code: 1,
        msg: "数据列表",
        list: [
          {
            vod_id: 8001,
            vod_name: "测试短剧 Beta",
            vod_pic: "/upload/beta.jpg",
            type_name: "剧集",
            vod_play_from: "beta",
            vod_play_url: "第1集$https://beta.test/1.m3u8",
          },
        ],
      });
    }
    return json({ code: 1, msg: "数据列表", list: [] });
  }

  throw new Error(`unexpected fetch: ${url}`);
};

const baseEnv = {
  USERS_KV: {
    async get(key) {
      if (key === "user@test") {
        return JSON.stringify({ approved: true, sources: ["huangguo"] });
      }
      if (key === "other@test") {
        return JSON.stringify({ approved: true, sources: ["heimuer"] });
      }
      return null;
    },
  },
};

async function call(path, options = {}) {
  const env = options.env ? { ...baseEnv, ...options.env } : baseEnv;
  const headers = {};
  const email = options.email === undefined ? "user@test" : options.email;
  if (email) headers["Cf-Access-Authenticated-User-Email"] = email;

  const request = new Request(`https://app.test${path}`, { headers });
  const waitUntil = [];
  const response = await onRequest({
    request,
    env,
    waitUntil(task) {
      waitUntil.push(task);
    },
  });
  await Promise.allSettled(waitUntil);

  const raw = response.clone();
  const text = await response.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // 图片等非 JSON 响应保留原文。
  }
  return { response, raw, status: response.status, body, text };
}

async function show(label, path, result) {
  console.log(`\n### ${label}`);
  console.log(`GET ${path}`);
  console.log(`HTTP ${result.status}`);
  if (result.response.headers.get("content-type")?.startsWith("image/")) {
    const bytes = await result.raw.arrayBuffer();
    console.log(`Content-Type: ${result.response.headers.get("content-type")}`);
    console.log(`Bytes: ${bytes.byteLength}`);
  } else {
    console.log(JSON.stringify(result.body, null, 2));
  }
}

function expect(condition, message) {
  assert.ok(condition, message);
}

// 播放地址现在一律 302 到本域代理，这里取回代理里的 src 做断言。
function proxiedSrc(result) {
  const location = result.response.headers.get("location") || "";
  if (!location.startsWith("https://app.test/huangguo/hls?")) return "";
  try {
    return new URL(location).searchParams.get("src") || "";
  } catch {
    return "";
  }
}

async function main() {
  console.log("== /huangguo 适配层验证（内存上游，不访问真实网络）==");

  // 1. 首次访问诊断端点：等待一次后台池同步，应看到 spider + type=1 候选。
  let path = "/huangguo/api.php/provide/vod/?ac=upstreams";
  let result = await call(path);
  await show("1. ac=upstreams（自动同步候选池）", path, result);
  expect(result.status === 200, "upstreams HTTP 200");
  expect(result.body.code === 1, "upstreams code 1");
  // 原生 + 2 个 MacCMS；镜像域名只用于接口换线，不再单独列成源。
  expect(result.body.count === 3, "should discover native + 2 MacCMS");
  expect(
    result.body.upstreams.filter((item) => item.kind === "huangguo-site").length === 0,
    "mirror domains are not exposed as standalone sources"
  );
  expect(result.body.defaultSlug === "huangguo-web", "default slug");
  expect(result.body.upstreams.every((item) => item.status === "unknown"), "initial status");

  // 2. ac=upstreams&probe=1：主动健康检查。
  path = "/huangguo/api.php/provide/vod/?ac=upstreams&probe=1";
  result = await call(path);
  await show("2. ac=upstreams&probe=1（主动健康检查）", path, result);
  expect(result.body.probe.ok === 3, "all 3 probes ok");
  expect(result.body.upstreams.every((item) => item.status === "ok"), "probe marks ok");

  // 3. ac=list：保持原有黄果分类。
  path = "/huangguo/api.php/provide/vod/?ac=list";
  result = await call(path);
  await show("3. ac=list（默认黄果分类）", path, result);
  expect(result.body.code === 1, "list code 1");
  expect(result.body.class.some((item) => item.type_id === "ai-duanju"), "has ai-duanju");

  // 4. ac=videolist：默认黄果首页，id 自动带 slug 命名空间。
  path = "/huangguo/api.php/provide/vod/?ac=videolist&pg=1";
  result = await call(path);
  await show("4. ac=videolist（默认黄果列表）", path, result);
  expect(result.body.code === 1, "videolist code 1");
  expect(result.body.list.length === 1, "one native item");
  expect(result.body.list[0].vod_id === "huangguo-web~12527", "namespaced id");

  // 5. ac=detail&ids=12527：旧链接必须照旧可用。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12527";
  result = await call(path);
  await show("5. ac=detail&ids=12527（旧链接兼容）", path, result);
  expect(result.body.code === 1, "detail code 1");
  expect(result.body.list.length === 1, "one detail");
  expect(result.body.list[0].vod_id === "12527", "legacy id preserved");
  expect(result.body.list[0].vod_play_url.includes("#"), "two episodes");

  // 6. ac=detail&ids=huangguo-web~12527：命名空间 id。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=huangguo-web~12527";
  result = await call(path);
  await show("6. ac=detail&ids=huangguo-web~12527（命名空间）", path, result);
  expect(result.body.list[0].vod_id === "huangguo-web~12527", "namespaced detail id");

  // 6b. 详情里的网页剧集地址应转成 /huangguo/play 惰性地址，不在详情阶段解析。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12600";
  result = await call(path);
  await show("6b. 网页剧集地址转惰性播放地址", path, result);
  const lazyUrl = result.body.list[0].vod_play_url.split("#")[0].split("$")[1];
  expect(lazyUrl.includes("/huangguo/play.m3u8?"), "lazy play url");
  expect(
    new URL(lazyUrl).searchParams.get("page") === "https://site.test/video/12600/ep-1/",
    "lazy play page hint"
  );
  expect(
    new URL(lazyUrl).searchParams.get("title") === "惰性解析测试",
    "lazy play title hint"
  );
  expect(result.body.list[0].vod_play_url.split("#").length === 2, "two lazy episodes");

  // 6c. 点播时才请求上游 /api/play，并 302 到真实流。
  const lazyPath = new URL(lazyUrl).pathname + new URL(lazyUrl).search;
  result = await call(lazyPath);
  await show("6c. /huangguo/play 302 到真实流", lazyPath, result);
  console.log(`Location: ${result.response.headers.get("location")}`);
  expect(result.status === 302, "play 302");
  // 浏览器直连优先：CDN 对住宅 IP 才给完整片源（Worker 出口只有预览片段）。
  expect(
    result.response.headers.get("location") === "https://cdn.test/play.m3u8",
    "play location direct"
  );

  // 直连失败时前端带 proxy=1 重试，走本域代理。
  result = await call(lazyPath + "&proxy=1");
  expect(
    proxiedSrc(result) === "https://cdn.test/play.m3u8",
    "play location proxied when proxy=1"
  );

  // 6d. Worker /api/play 返回空时，回退到详情页 videoInitialData。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12700";
  result = await call(path);
  await show("6d. Worker play 为空时回退页面", path, result);
  // 逐集探测会把没有源的集过滤掉，这里取剩下的最后一集（就是页面兜底那集）。
  const fallbackEpisodes = result.body.list[0].vod_play_url.split("#");
  const fallbackLazy = fallbackEpisodes[fallbackEpisodes.length - 1].split("$")[1];
  const fallbackPath = new URL(fallbackLazy).pathname + new URL(fallbackLazy).search;
  result = await call(fallbackPath);
  await show("6e. 页面兜底 302 到真实流", fallbackPath, result);
  console.log(`Location: ${result.response.headers.get("location")}`);
  expect(result.status === 302, "page fallback 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/from-page.m3u8",
    "page fallback location direct"
  );

  // 6f. 所有兜底都失败时，502 JSON 必须带 attempts。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12800";
  result = await call(path);
  await show("6f. 无片源详情生成惰性地址", path, result);
  const noMediaLazy = result.body.list[0].vod_play_url.split("#")[0].split("$")[1];
  const noMediaPath = new URL(noMediaLazy).pathname + new URL(noMediaLazy).search;
  result = await call(noMediaPath);
  await show("6g. 全部兜底失败返回 attempts", noMediaPath, result);
  expect(result.status === 502, "no media 502");
  expect(result.body.kind === "no_playable", "no media kind");
  expect(Array.isArray(result.body.attempts) && result.body.attempts.length >= 2, "attempts present");
  expect(
    result.body.attempts.some((item) => item.step === "worker-play" && item.ok === false),
    "worker attempt visible"
  );
  expect(
    Array.isArray(result.body.tried) && result.body.tried.includes("huangguo-web"),
    "tried includes requested upstream"
  );
  // 默认不跨站：黄果源里绝不能冒出其他上游的片子。
  expect(
    !result.body.tried.some((slug) => slug === "alpha" || slug === "beta"),
    "no cross-source failover by default"
  );

  // 6h. 真实 Worker 缺陷模拟：详情页地址必须出现在惰性 URL 里。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12900";
  result = await call(path);
  await show("6h. Worker 页面兜底测试详情", path, result);
  const workerBugLazy = result.body.list[0].vod_play_url.split("#")[0].split("$")[1];
  expect(
    new URL(workerBugLazy).searchParams.get("page") === "https://site.test/video/12900/ep-1/",
    "worker bug page hint"
  );
  const workerBugPath = new URL(workerBugLazy).pathname + new URL(workerBugLazy).search;
  result = await call(workerBugPath);
  await show("6i. 带 page 后 Worker 页面兜底成功", workerBugPath, result);
  console.log(`Location: ${result.response.headers.get("location")}`);
  expect(result.status === 302, "worker page bug 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/from-page-12900.m3u8",
    "worker page bug location direct"
  );

  // 6j. 旧惰性 URL 没有 page 时，v3 会自动回详情取 page，仍然能播。
  path = "/huangguo/play.m3u8?up=huangguo-web&id=12900&ep=1";
  result = await call(path);
  await show("6j. 旧惰性 URL 自动回详情取 page", path, result);
  console.log(`Location: ${result.response.headers.get("location")}`);
  expect(result.status === 302, "legacy lazy 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/from-page-12900.m3u8",
    "legacy lazy location direct"
  );

  // 6k. 播放代理：m3u8 改写 + key/分片按 CORS 能力直连或代理。
  const hlsSrc = "https://cdn.test/play.m3u8";
  const hlsPath =
    "/huangguo/hls?src=" +
    encodeURIComponent(hlsSrc) +
    "&ref=" +
    encodeURIComponent("https://site.test/") +
    "&sig=" +
    signProxySrc(hlsSrc);
  result = await call(hlsPath);
  await show("6k. 播放代理改写 m3u8", hlsPath, result);
  expect(result.status === 200, "hls 200");
  expect(
    String(result.response.headers.get("content-type")).includes("mpegurl"),
    "hls content type"
  );
  expect(
    result.response.headers.get("access-control-allow-origin") === "*",
    "hls cors"
  );
  const playlist = result.text;
  expect(playlist.startsWith("#EXTM3U"), "playlist passthrough");
  // key 的 ticket 绑定取清单时的出口 IP，所以必须全部走代理，不能直连。
  expect(
    playlist.includes("/huangguo/hls?src=https%3A%2F%2Fcdn.test%2Fenkey%3Fx%3D1"),
    "key proxied"
  );
  expect(
    playlist.includes("/huangguo/hls?src=https%3A%2F%2Fcdn.test%2Fseg%2F1.ts"),
    "segment proxied"
  );
  expect(
    playlist.includes("/huangguo/hls?src=https%3A%2F%2Fnocors.test%2F2.ts"),
    "cross-host segment proxied"
  );
  expect(
    playlist.includes("/huangguo/hls?src=https%3A%2F%2Fcdn.test%2Faudio.m3u8"),
    "nested playlist proxied"
  );

  // 6j1. Worker 请求必须带反爬签名头，否则 403 sig_missing。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=12527&ep=1&page=" +
    encodeURIComponent("https://site.test/video/12527/ep-1/");
  result = await call(path);
  const signedHeaders = capture.playHeaders || {};
  expect(Boolean(signedHeaders["X-HG-Sig"]), "worker play carries X-HG-Sig");
  expect(Boolean(signedHeaders["X-HG-Ts"]), "worker play carries X-HG-Ts");
  expect(
    signedHeaders.Origin === "https://test-origin.example",
    "origin comes from the spider"
  );
  // 签名必须用脚本里的密钥算，密钥一换就能自动跟随。
  const win = Number(signedHeaders["X-HG-Ts"]) / 300;
  const expectSig = crypto
    .createHmac("sha256", "test-secret-123")
    .update(`${win}\n/api/play?url=12527&ep=1`)
    .digest("hex");
  expect(
    String(signedHeaders["X-HG-Sig"]).toLowerCase() === expectSig,
    "signature uses the parsed secret"
  );

  // 6j2. 新版取址带 cdn 鉴权：必须强制走代理，并把 ak/av 带下去。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=13600&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13600/ep-1/");
  result = await call(path);
  await show("6j2. 取址带 CDN 鉴权", path, result);
  expect(result.status === 302, "auth playback 302");
  const authLocation = String(result.response.headers.get("location") || "");
  console.log("  location =", authLocation.slice(0, 160));
  expect(authLocation.includes("/huangguo/hls?"), "auth playback goes through proxy");
  expect(authLocation.includes("ak=x-cdn-auth"), "auth key carried");
  expect(authLocation.includes("av=4aae16c3b20e"), "auth value carried");

  // 6k2. 没有签名的代理地址一律拒绝，防止被当成开放代理刷流量。
  result = await call(
    "/huangguo/hls?src=" + encodeURIComponent("https://cdn.test/play.m3u8")
  );
  await show("6k2. 无签名代理", "/huangguo/hls?src=…", result);
  expect(result.status === 403, "unsigned hls 403");

  // 6k3. 已登录用户可以把任意地址换成带签名的代理地址（浏览器解析出的地址用）。
  result = await call(
    "/huangguo/?ac=signproxy&src=" + encodeURIComponent("https://cdn.test/play.m3u8")
  );
  await show("6k3. 生成签名代理地址", "/huangguo/?ac=signproxy&src=…", result);
  expect(result.status === 200 && result.body.code === 1, "signproxy code");
  expect(String(result.body.url).includes("&sig="), "signproxy adds sig");
  const signedPath = new URL(String(result.body.url)).pathname +
    `?${new URL(String(result.body.url)).searchParams.toString()}`;
  result = await call(signedPath);
  await show("6k4. 签名地址可用", signedPath, result);
  expect(result.status === 200, "signed hls works");

  // 6k5. 封面代理要求登录，匿名直接 401。
  result = await call(
    "/huangguo/media?src=" + encodeURIComponent("https://img.test/cover.jpg"),
    { email: null }
  );
  expect(result.status === 401, "anonymous media 401");

  // 6l. 旧站彻底失败时，按剧名自动切到有同名剧的上游。
  // 6l. 默认不跨站：同一部剧在 alpha 有，但黄果源里不该出现。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=13000&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13000/ep-1/") +
    "&title=" +
    encodeURIComponent("测试短剧 Alpha");
  result = await call(path);
  await show("6l. 默认不跨站兜底", path, result);
  expect(result.status === 502, "no cross-source by default");
  expect(result.body.kind === "no_playable", "no cross kind");

  // 6l2. 显式 cross=1 才允许跨站兜底。
  result = await call(path + "&cross=1");
  await show("6l2. cross=1 才跨站兜底", path + "&cross=1", result);
  expect(result.status === 302, "cross failover 302");
  expect(
    proxiedSrc(result) === "https://alpha.test/1.m3u8",
    "cross failover to alpha play url"
  );

  // 6m. 详情响应附带候选上游，供前端切源使用。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=13000";
  result = await call(path);
  const candidates = result.body.list[0].upstream_candidates;
  expect(Array.isArray(candidates) && candidates.length >= 1, "detail candidates");
  expect(candidates[0].slug === "huangguo-web", "candidate prefers requested upstream");
  // 候选也只能是黄果这一家，不能把别的站塞进黄果源的切源列表。
  expect(
    candidates.every((item) =>
      ["huangguo", "huangguo-me", "huangguo-site"].includes(item.kind)
    ),
    "candidates stay in the huangguo family"
  );

  // 6n. 上游字段改名（data.play_url）时，深度搜索要能捞出来。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=13100&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13100/ep-1/");
  result = await call(path);
  await show("6n. 嵌套字段里的播放地址", path, result);
  expect(result.status === 302, "deep url 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/deep.m3u8",
    "deep url extracted"
  );

  // 6o. playdebug：把每一步上游原始返回打出来。
  path =
    "/huangguo/api.php/provide/vod/?ac=playdebug&up=huangguo-web&id=13100&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13100/ep-1/");
  result = await call(path);
  await show("6o. 播放解析诊断", path, result);
  expect(result.body.code === 1, "playdebug code");
  expect(Array.isArray(result.body.steps) && result.body.steps.length >= 3, "playdebug steps");
  expect(
    result.body.steps.some((item) => item.foundMedia === "https://cdn.test/deep.m3u8"),
    "playdebug found media"
  );
  expect(result.body.resolved.url === "https://cdn.test/deep.m3u8", "playdebug resolved");

  // 6p. playprobe：多种请求姿势都要有逐步结果，方便判断是不是被反爬挡了。
  path = "/huangguo/api.php/provide/vod/?ac=playprobe&up=huangguo-web&id=13000&ep=1&title=" + encodeURIComponent("测试短剧 Alpha");
  result = await call(path);
  await show("6p. 多姿势播放探测", path, result);
  expect(result.body.code === 1, "playprobe code");
  expect(
    Array.isArray(result.body.steps) && result.body.steps.length >= 4,
    "playprobe steps"
  );
  expect(
    result.body.steps.some((item) => item.label === "baseline"),
    "playprobe baseline"
  );

  // 6q. 刚更新的剧集：上游有 duration 没地址，报 media_pending 并给出人话提示。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=13200&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13200/ep-1/");
  result = await call(path);
  await show("6q. 刚更新无片源", path, result);
  expect(result.status === 502, "pending 502");
  expect(result.body.kind === "media_pending", "pending kind");
  expect(result.body.msg.includes("还没生成播放地址"), "pending msg");

  // 6r. 命名空间 id（slug~id）漏进播放参数时也要能用。
  path = "/huangguo/api.php/provide/vod/?ac=playdebug&up=huangguo-web&id=huangguo-web~13100&ep=1";
  result = await call(path);
  await show("6r. playdebug 容忍命名空间 id", path, result);
  expect(result.body.id === "13100", "playdebug strips namespace");
  expect(
    result.body.resolved.url === "https://cdn.test/deep.m3u8",
    "playdebug resolves after stripping"
  );

  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=huangguo-web~13100&ep=1&page=" +
    encodeURIComponent("https://site.test/video/huangguo-web~13100/ep-1/");
  result = await call(path);
  await show("6s. 播放容忍命名空间 id", path, result);
  expect(result.status === 302, "play with namespaced id 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/deep.m3u8",
    "play strips namespace"
  );

  // 6t. 批量片源自检。
  path = "/huangguo/api.php/provide/vod/?ac=playcheck&up=huangguo-web&ids=huangguo-web~13100";
  result = await call(path);
  await show("6t. 批量片源自检", path, result);
  expect(result.body.code === 1, "playcheck code");
  expect(result.body.rows.length === 1 && result.body.rows[0].id === "13100", "playcheck rows");
  expect(result.body.rows[0].ok === false, "playcheck detects empty media");

  // 6u. 加密封面：原始字节不是图片时，借上游 Worker 的 /media 解密。
  path = "/huangguo/media?src=" + encodeURIComponent("https://cdn.test/cover.bin") + "&up=huangguo-web";
  result = await call(path);
  const coverBytes = new Uint8Array(await result.raw.arrayBuffer());
  expect(result.status === 200, "media decrypt 200");
  expect(
    result.response.headers.get("content-type") === "image/png",
    "media decrypt content type"
  );
  expect(
    coverBytes[0] === 0x89 && coverBytes[1] === 0x50,
    "media decrypt png magic"
  );

  // 6v. key/分片返回 200 但空内容时，要明确报错，别让播放器无限转圈。
  path =
    "/huangguo/hls?src=" +
    encodeURIComponent("https://cdn.test/empty.ts") +
    "&sig=" +
    signProxySrc("https://cdn.test/empty.ts");
  result = await call(path);
  await show("6v. 空 key/分片", path, result);
  expect(result.status === 502, "empty body 502");
  expect(String(result.body.error || "").includes("空内容"), "empty body error msg");

  // 6w. 老剧需要会话 cookie：预热后重试接口要能拿到地址。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=13300&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13300/ep-1/");
  result = await call(path);
  await show("6w. cookie 预热后拿到播放地址", path, result);
  expect(result.status === 302, "cookie retry 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/cookie.m3u8",
    "cookie retry location"
  );

  // 6x. 主站接口 404 时自动换镜像线路。
  path =
    "/huangguo/play.m3u8?up=huangguo-web&id=13400&ep=1&page=" +
    encodeURIComponent("https://site.test/video/13400/ep-1/");
  result = await call(path, { env: { HUANGGUO_MIRRORS: "https://mirror.test" } });
  await show("6x. 镜像线路兜底", path, result);
  expect(result.status === 302, "mirror failover 302");
  expect(
    result.response.headers.get("location") === "https://cdn.test/mirror.m3u8",
    "mirror failover location"
  );

  // 6y. 新站兜底必须按真实集号取章节，不能拿最后一集顶替。
  const mePlay = (ep) =>
    "/huangguo/play.m3u8?up=huangguo-web&id=13000&ep=" +
    ep +
    "&page=" +
    encodeURIComponent("https://site.test/video/13000/ep-1/") +
    "&title=" +
    encodeURIComponent("测试短剧");

  result = await call(mePlay(2));
  await show("6y. 新站第2集按集号命中", mePlay(2), result);
  expect(result.status === 302, "me episode 2 302");
  expect(
    proxiedSrc(result) === "https://huangguo.me/h5/m3u8/v3/ep2.m3u8",
    "me episode 2 maps by currentEpisode"
  );

  result = await call(mePlay(3));
  await show("6z. 新站没有第3集时明确失败", mePlay(3), result);
  expect(result.status === 502, "me missing episode 502");
  const meEpisodeAttempt = (result.body.attempts || []).find(
    (item) => item.step === "huangguo-me-episode"
  );
  expect(!!meEpisodeAttempt && meEpisodeAttempt.ok === false, "me episode miss reported");
  expect(
    JSON.stringify(meEpisodeAttempt.available) === "[1,2]",
    "me available episodes listed"
  );

  // 7. MacCMS 上游按 slug 路由 + ac=list。
  path = "/huangguo/api.php/provide/vod/?ac=list&slug=alpha";
  result = await call(path);
  await show("7. ac=list&slug=alpha（MacCMS 分类）", path, result);
  expect(result.body.class[0].type_name === "电影", "alpha class");

  // 8. MacCMS 列表按 slug 路由。
  path = "/huangguo/api.php/provide/vod/?ac=videolist&slug=alpha&pg=1";
  result = await call(path);
  await show("8. ac=videolist&slug=alpha（MacCMS 列表）", path, result);
  expect(result.body.list[0].vod_id === "alpha~9001", "alpha namespaced id");

  // 9. MacCMS 详情按 slug 路由。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=alpha~9001";
  result = await call(path);
  await show("9. ac=detail&ids=alpha~9001（MacCMS 详情）", path, result);
  expect(result.body.list[0].vod_play_url.includes("alpha.test"), "alpha play url");

  // 9b. 裸 id + slug 参数：按 slug 路由详情，并回填命名空间。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=9001&slug=alpha";
  result = await call(path);
  await show("9b. ac=detail&ids=9001&slug=alpha（按 slug 路由裸 id）", path, result);
  expect(result.body.list[0].vod_id === "alpha~9001", "slug-routed detail id");

  // 10. 跨上游并发搜索合并。
  path = "/huangguo/api.php/provide/vod/?ac=videolist&wd=%E6%B5%8B%E8%AF%95%E7%9F%AD%E5%89%A7";
  result = await call(path);
  await show("10. ac=videolist&wd=测试短剧（跨上游合并）", path, result);
  expect(result.body.code === 1, "search code 1");
  expect(result.body.list.length === 3, "merged 3 upstream results");
  expect(
    result.body.list.every((item) => item.vod_id.includes("~")),
    "all search ids namespaced"
  );
  expect(result.body.list[0].source_key === "huangguo", "native source key");
  expect(result.body.list[1].source_key === "hg_alpha", "alpha source key");
  expect(result.body.list[1].source_name === "Alpha 资源", "alpha source name");

  // 10b. 关键词屏蔽：命中「男同」这类关键词的条目在列表里直接消失。
  path = "/huangguo/api.php/provide/vod/?ac=videolist&slug=huangguo&t=ai-duanju&pg=1";
  result = await call(path);
  expect(result.body.list.length === 1, "list has the item before blocking");
  result = await call(path, { env: { HUANGGUO_BLOCK_KEYWORDS: "测试短剧" } });
  await show("10b. 关键词屏蔽（列表）", path, result);
  expect(result.body.list.length === 0, "blocked keyword hides list item");

  // 10c. 详情同样挡住。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12527";
  result = await call(path, { env: { HUANGGUO_BLOCK_KEYWORDS: "测试短剧" } });
  await show("10c. 关键词屏蔽（详情）", path, result);
  expect(result.body.msg === "该内容已被屏蔽", "blocked keyword hides detail");

  // 10d. 默认就带「男同」关键词，不用配环境变量。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12527";
  result = await call(path);
  expect(result.body.list.length === 1, "normal detail still visible");

  // 10g. 在线字幕：OpenSubtitles 搜索 + 下载。
  const subEnv = { OPENSUBTITLES_API_KEY: "test-os-key" };
  const searchRes = await onRequest({
    request: new Request(
      "https://app.test/huangguo/?ac=subsearch&title=Interstellar&year=2014&type=movie",
      {
        headers: {
          "Cf-Access-Authenticated-User-Email": "user@test",
          "Api-Key": "test-os-key",
        },
      }
    ),
    env: { ...baseEnv, ...subEnv },
    waitUntil() {},
  });
  const searchBody = await searchRes.json();
  console.log("  [10g] 在线字幕搜索:", JSON.stringify(searchBody));
  expect(searchBody.list.length === 1, "subsearch row count");
  expect(searchBody.list[0].fileId === 123456, "subsearch file id");
  expect(searchBody.list[0].language === "zh-cn", "subsearch language");

  const dlRes = await onRequest({
    request: new Request("https://app.test/huangguo/?ac=subdownload&file=123456", {
      headers: { "Cf-Access-Authenticated-User-Email": "user@test" },
    }),
    env: { ...baseEnv, ...subEnv },
    waitUntil() {},
  });
  const dlBody = await dlRes.json();
  console.log("  [10h] 在线字幕下载:", JSON.stringify(dlBody).slice(0, 120));
  expect(dlBody.code === 1 && dlBody.content.includes("你好，世界"), "subdownload content");

  // 没配 key 时要明确提示，而不是静默失败。
  const noKeyRes = await onRequest({
    request: new Request("https://app.test/huangguo/?ac=subsearch&title=x", {
      headers: { "Cf-Access-Authenticated-User-Email": "user@test" },
    }),
    env: { ...baseEnv },
    waitUntil() {},
  });
  expect(noKeyRes.status === 500, "subsearch without key 500");

  // 10e. 字幕翻译：走 DeepSeek 接口，返回逐行译文。
  const translateEnv = { DEEPSEEK_API_KEY: "test-key" };
  const translateReq = new Request("https://app.test/huangguo/?ac=translate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cf-Access-Authenticated-User-Email": "user@test",
    },
    body: JSON.stringify({
      items: [{ text: "Hello" }, { text: "Goodbye" }],
      to: "zh",
    }),
  });
  const translateRes = await onRequest({
    request: translateReq,
    env: { ...baseEnv, ...translateEnv },
    waitUntil() {},
  });
  const translateBody = await translateRes.json();
  console.log("  [10e] 字幕翻译:", JSON.stringify(translateBody));
  expect(translateBody.items.length === 2, "translate row count");
  expect(translateBody.items[0].text === "译:Hello", "translate first line");

  // 10f. 已经是中文的行原样返回，不送去翻译（中文剧不该花钱）。
  const zhReq = new Request("https://app.test/huangguo/?ac=translate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cf-Access-Authenticated-User-Email": "user@test",
    },
    body: JSON.stringify({
      items: [{ text: "你好，今天怎么样？" }, { text: "Hello" }],
      to: "zh",
    }),
  });
  const zhRes = await onRequest({
    request: zhReq,
    env: { ...baseEnv, DEEPSEEK_API_KEY: "test-key" },
    waitUntil() {},
  });
  const zhBody = await zhRes.json();
  console.log("  [10f] 中文行不翻译:", JSON.stringify(zhBody));
  expect(
    zhBody.items[0].text === "你好，今天怎么样？",
    "chinese line stays untouched"
  );
  expect(zhBody.items[1].text === "译:Hello", "english line still translated");

  // 11. 确实没有内容：code 1 + 没有找到内容。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=alpha~9999";
  result = await call(path);
  await show("11. ac=detail&ids=alpha~9999（真实未找到）", path, result);
  expect(result.body.code === 1, "not found code 1");
  expect(result.body.msg === "没有找到内容", "not found msg");

  // 11b. 详情存在但 episodes 为空：明确 no_playable，并带诊断信息。
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=99999";
  result = await call(path);
  await show("11b. 详情存在但 episodes 为空", path, result);
  expect(result.body.code === 0, "empty episodes code 0");
  expect(result.body.error.kind === "no_playable", "empty episodes kind");
  expect(result.body.error.details.episodes === 0, "empty episodes details");
  expect(result.body.msg.includes("episodes 为空"), "empty episodes concrete msg");

  // 11c. 新站 m3u8 代理：相对 key/分片必须改写成绝对地址。
  const meSrc = "https://huangguo.me/h5/m3u8/test.m3u8";
  path =
    "/huangguo/m3u8?src=" +
    encodeURIComponent(meSrc) +
    "&ref=" +
    encodeURIComponent("https://huangguo.me/play/qmnslgqb/29680/") +
    "&sig=" +
    signProxySrc(meSrc);
  result = await call(path);
  await show("11c. 新站 m3u8 代理重写", path, result);
  expect(result.status === 200, "m3u8 proxy 200");
  expect(
    result.response.headers.get("content-type").includes("mpegurl"),
    "m3u8 proxy content type"
  );
  // 新站没有 CORS 头：key 和分片都必须走本域代理，否则 hls.js 解不出分片。
  expect(
    result.text.includes("/huangguo/hls?src=https%3A%2F%2Fhuangguo.me%2Fenkey%3Fx%3D1"),
    "m3u8 key proxied when no CORS"
  );
  expect(
    result.text.includes("/huangguo/hls?src=https%3A%2F%2Fhuangguo.me%2Fseg%2F1.ts"),
    "m3u8 segment proxied when no CORS"
  );

  // 12. 图片代理保持可用。
  path = "/huangguo/media?src=https%3A%2F%2Fimg.test%2Fcover.jpg&up=huangguo-web";
  result = await call(path);
  await show("12. /huangguo/media（图片代理）", path, result);
  expect(result.status === 200, "media 200");
  expect(result.response.headers.get("content-type") === "image/png", "media type");

  // 13. Cf-Access 鉴权保持。
  path = "/huangguo/api.php/provide/vod/?ac=list";
  result = await call(path, { email: "" });
  await show("13a. 无 Cf-Access 用户（401）", path, result);
  expect(result.status === 401, "unauth 401");

  result = await call(path, { email: "other@test" });
  await show("13b. 无 huangguo 权限（403）", path, result);
  expect(result.status === 403, "forbidden 403");

  // 14. 上游 522：HTTP 200 + code 0 + 具体 msg，而不是“没有找到内容”。
  const brokenEnv = {
    HUANGGUO_UPSTREAMS: JSON.stringify([
      {
        key: "broken",
        name: "Broken 资源",
        api: "https://broken.test/api.php/provide/vod/",
      },
    ]),
  };
  path = "/huangguo/api.php/provide/vod/?ac=videolist&slug=broken&pg=1";
  result = await call(path, { env: brokenEnv });
  await show("14. 上游 522（code 0 + error）", path, result);
  expect(result.status === 200, "522 envelope HTTP 200");
  expect(result.body.code === 0, "522 code 0");
  expect(result.body.msg.includes("HTTP 522"), "522 concrete msg");
  expect(result.body.msg.includes("没有找到内容") === false, "not disguised as not-found");
  expect(result.body.error.kind === "http", "522 error kind");
  expect(result.body.error.status === 522, "522 error status");
  expect(typeof result.body.error.ms === "number", "522 error ms");

  // 15. 连续失败触发熔断。
  await call(path, { env: brokenEnv });
  await call(path, { env: brokenEnv });
  result = await call(path, { env: brokenEnv });
  await show("15. 连续失败后的熔断（circuit_open）", path, result);
  expect(result.body.code === 0, "circuit code 0");
  expect(result.body.error.kind === "circuit_open", "circuit kind");
  expect(result.body.msg.includes("冷却"), "circuit msg");

  path = "/huangguo/api.php/provide/vod/?ac=upstreams";
  result = await call(path, { env: brokenEnv });
  await show("16. ac=upstreams&slug 状态（熔断可见）", path, result);
  expect(result.body.upstreams[0].status === "circuit_open", "upstream reports circuit");
  expect(result.body.upstreams[0].lastError.kind === "http", "last error visible");

  // 17. 超时。
  const slowEnv = {
    HUANGGUO_UPSTREAMS: JSON.stringify([
      {
        key: "slow",
        name: "Slow 资源",
        api: "https://slow.test/api.php/provide/vod/",
      },
    ]),
    HUANGGUO_TIMEOUT_MS: "3000",
  };
  path = "/huangguo/api.php/provide/vod/?ac=videolist&slug=slow&pg=1";
  result = await call(path, { env: slowEnv });
  await show("17. 上游超时（code 0 + timeout）", path, result);
  expect(result.body.code === 0, "timeout code 0");
  expect(result.body.error.kind === "timeout", "timeout kind");
  expect(result.body.msg.includes("超时"), "timeout msg");

  // 18. 非 JSON。
  const parseEnv = {
    HUANGGUO_UPSTREAMS: JSON.stringify([
      {
        key: "parsebad",
        name: "ParseBad 资源",
        api: "https://parsebad.test/api.php/provide/vod/",
      },
    ]),
  };
  path = "/huangguo/api.php/provide/vod/?ac=videolist&slug=parsebad&pg=1";
  result = await call(path, { env: parseEnv });
  await show("18. 上游返回非 JSON（code 0 + parse）", path, result);
  expect(result.body.code === 0, "parse code 0");
  expect(result.body.error.kind === "parse", "parse kind");

  // 19. 详情上游 522，不能退化成“没有找到内容”。
  const failNativeEnv = {
    HUANGGUO_UPSTREAMS: JSON.stringify([
      {
        key: "huangguo_web",
        name: "黄果短剧",
        kind: "huangguo",
        api: "https://failnative.test",
        site: "https://site.test",
      },
    ]),
  };
  path = "/huangguo/api.php/provide/vod/?ac=detail&ids=12527";
  result = await call(path, { env: failNativeEnv });
  await show("19. 详情上游 522（保留真实原因）", path, result);
  expect(result.body.code === 0, "detail 522 code 0");
  // worker 挂了会自动退到站点接口，所以这里可能报 522（worker）也可能报站点侧的 4xx/5xx，
  // 关键是必须暴露真实的上游故障，不能伪装成"没有找到内容"。
  expect(/HTTP [45]\d\d/.test(result.body.msg), "detail 522 msg keeps upstream status");
  expect(result.body.msg.includes("没有找到内容") === false, "detail not disguised");

  console.log("\n== 全部断言通过 ==");
}

main().catch((error) => {
  console.error("\n验证失败:", error);
  process.exitCode = 1;
});
