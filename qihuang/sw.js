/* 岐黄 · 离线缓存（Service Worker）
 * 作用：第一次打开后把网页与术语数据存进本浏览器，之后打开更快，没网也能查词。
 * 只缓存本站自己的文件（同源 GET 请求）；对话请求发往模型服务商，不经过这里、也不缓存。
 * 策略：
 *   - 网页本身：先联网取最新版，没网时用缓存（所以上线新版后刷新即可看到）；
 *   - 带 ?v= 版本号的样式与脚本：版本号变了就是新文件，直接用缓存；
 *   - data.js、ipa.js 等其他文件：先用缓存立即显示，同时在后台联网更新缓存。
 * 不保存任何密钥、提问或个人数据。
 */
var CACHE = "qihuang-v1";

function scopeUrl(path) { return new URL(path, self.registration.scope).href; }

// 从网页里找出带 ?v= 的样式与脚本地址
function versionedAssets(html) {
  var out = [], re = /(?:href|src)="([^"]+\?v=[^"]+)"/g, m;
  while ((m = re.exec(html))) out.push(scopeUrl(m[1]));
  return out;
}

// 删掉网页已不再引用的旧版本样式与脚本
function pruneOld(cache, keep) {
  return cache.keys().then(function (reqs) {
    return Promise.all(reqs.map(function (req) {
      if (req.url.indexOf("?v=") !== -1 && keep.indexOf(req.url) === -1) return cache.delete(req);
      return null;
    }));
  });
}

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return fetch(scopeUrl("./"), { cache: "no-cache" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.clone().text().then(function (html) {
        return cache.put(scopeUrl("./"), res).then(function () {
          return cache.addAll([scopeUrl("data.js"), scopeUrl("ipa.js")].concat(versionedAssets(html)));
        });
      });
    });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) { return n.indexOf("qihuang-") === 0 && n !== CACHE; })
      .map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // 模型接口等外部请求不处理
  if (url.href.indexOf(self.registration.scope) !== 0) return;
  if (/\/sw\.js$/.test(url.pathname)) return;

  // 网页本身：先联网，没网用缓存
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then(function (res) {
      if (res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) {
          copy.text().then(function (html) {
            cache.put(scopeUrl("./"), new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
            pruneOld(cache, versionedAssets(html));
          });
        });
      }
      return res;
    }).catch(function () {
      return caches.match(scopeUrl("./")).then(function (hit) { return hit || Response.error(); });
    }));
    return;
  }

  // 带版本号的样式与脚本：先用缓存
  if (url.search.indexOf("v=") !== -1) {
    event.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return res;
      });
    }));
    return;
  }

  // 其他（data.js、ipa.js 等）：先用缓存立即显示，后台联网更新
  event.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      var update = fetch(req).then(function (res) {
        if (res.ok) cache.put(url.origin + url.pathname, res.clone());
        return res;
      });
      if (hit) { update.catch(function () {}); return hit; }
      return update;
    });
  }));
});
