# 何必看清 · 像素镜相机

**打开就能用：https://pixel-lens-camera.sj9292008133.workers.dev**

用手机浏览器打开，实时把摄像头画面变成「何必看清像素镜」看到的样子，拍下像素照片并保存到本机相册。不用安装 App，照片只在手机里处理，不会上传到任何地方。

| 取景 | 拍出的照片 |
|---|---|
| ![取景画面](docs/screenshot.jpg) | ![像素照片](docs/sample-photo.jpg) |

## 灵感：不用电的像素透镜

「何必看清像素镜」是一块普通的透明亚克力透镜，不依赖任何电子元件、屏幕或通电设备。它能把世界「看朦」并打上马赛克，靠的是内部「两层一凹」的几何结构：

1. 前层直条纹：竖直方向的柱面条纹，把景物在纵向上拉伸，分散成一条条独立的直线。
2. 后层横条纹：水平方向的条纹再横向切分。两层相互垂直的条纹交叠，像网格一样把连续画面切成一个个小正方形像素格。
3. 凹透镜：把画面整体缩小，进一步弱化细节，同时保证看到的仍是正像，不会上下或左右颠倒。

## 网页怎么模拟它

全部在手机显卡上实时计算（WebGL），三步和透镜一一对应：

| 透镜结构 | 网页里的做法 |
|---|---|
| 前层直条纹 | 每个像素格内按竖条取样，保留一条条竖向拉伸的色带 |
| 后层横条纹 | 把每个格子横向切分取平均，两层合起来成为方格像素；每格加上交叉柱面的立体光泽和格缝 |
| 凹透镜 | 画面整体缩小、边缘轻微收缩，保持正像；超出摄像头视野的地方是透镜暗边 |

另外还模拟了亚克力的质感：暗部略微提亮、带一点冷色调；可以打开圆形镜片外框，镜片外是变暗的原始景物。

## 使用方法

1. 用手机浏览器打开上面的网址，点「打开相机」，允许使用相机。
2. 调节滑块：像素格（格子大小）、凹透镜（缩小程度）、条纹（光泽和条纹的强弱）。
3. 左上「镜片」切换圆形镜片外框；右上「前后」切换前后摄像头；按住右下「原」可以临时看原始画面。
4. 按中间的快门拍照，再点「保存到相册」：
   - iPhone：在弹出的菜单里选「存储图像」，照片会存进「照片」App（也可以长按照片选「添加到照片」）。
   - 安卓：选「相册」「图库」或「Google 相册」。
   - 不支持分享菜单的浏览器会直接下载照片。

开着镜片外框时，照片是镜片的 2048×2048 正方形特写；关掉外框时，照片和手机屏幕同比例，长边 3000 像素。格子越小，景物越清楚。可以「添加到主屏幕」当作 App 使用，打开过一次后离线也能用。

网页没办法跳过系统菜单直接写入相册，这是手机系统的安全限制，所以保存时需要在系统菜单里点一下。

## 开发

纯静态网页，没有依赖，不需要构建：`index.html`、`style.css`、`app.js`（着色器在里面）、`sw.js`（离线缓存）。本地预览：

```bash
python3 -m http.server 8000   # 然后打开 http://localhost:8000（localhost 可以使用相机）
```

部署到 Cloudflare：`npx wrangler deploy`（配置在 `wrangler.jsonc`）。

## English

**Pixel Lens Camera** — https://pixel-lens-camera.sj9292008133.workers.dev

A phone web camera that recreates, in real time with WebGL, an unpowered acrylic "pixel lens": a front layer of vertical cylindrical ridges stretches the scene into vertical streaks, a back layer of horizontal ridges cuts them again so the two crossed layers split the picture into square cells, and a concave element reduces the whole view while keeping it upright. Adjust cell size, lens strength and ridge texture, switch cameras, take a photo and save it to the photo library through the share sheet. Everything runs on the device; nothing is uploaded. Plain static files, MIT licensed.
