// 何必看清 · 像素镜相机
// Simulates the unpowered acrylic "pixel lens" ("两层一凹") on the phone camera in
// real time with WebGL, and saves photos to the phone's album through the share sheet.
//
//   1. Front layer, vertical cylindrical ridges: each column of the image is spread
//      out vertically into its own streak.
//   2. Back layer, horizontal ridges: the streaks are cut again horizontally; the two
//      crossed layers split the picture into square cells, each one a small
//      pillow-shaped lenslet with its own sheen and seams.
//   3. Concave lens: the whole picture is reduced (a wider, smaller, upright view)
//      with the slight rim compression of a diverging lens.
//
// Everything happens on the device; nothing is uploaded.
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("view");
  var video = document.createElement("video");
  video.setAttribute("playsinline", "");
  video.muted = true;
  video.autoplay = true;

  var state = {
    facing: "environment",
    stream: null,
    lens: true,
    raw: false,
    cell: 10,
    minify: 30,
    ridge: 55,
    lastFile: null,
    lastUrl: null,
  };

  // ---------------------------------------------------------------- settings
  try {
    var saved = JSON.parse(localStorage.getItem("pixel-lens-v2") || "{}");
    ["cell", "minify", "ridge"].forEach(function (k) { if (typeof saved[k] === "number") state[k] = saved[k]; });
    if (typeof saved.lens === "boolean") state.lens = saved.lens;
  } catch (e) { /* private mode */ }
  function persist() {
    try { localStorage.setItem("pixel-lens-v2", JSON.stringify({ cell: state.cell, minify: state.minify, ridge: state.ridge, lens: state.lens })); } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- WebGL
  var VERT = "attribute vec2 a;varying vec2 v;void main(){v=a*0.5+0.5;gl_Position=vec4(a,0.,1.);}";
  var FRAG = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "varying vec2 v;",
    "uniform sampler2D uTex;",
    "uniform vec2 uRes;      // full frame size in pixels",
    "uniform vec2 uView;     // size of the part being drawn (a photo can be a square crop)",
    "uniform vec2 uOrigin;   // where that part starts in the full frame",
    "uniform float uPx;      // device pixels per CSS pixel (keeps rims and seams crisp at any size)",
    "uniform vec2 uVid;      // video size in pixels",
    "uniform float uCell;    // cell size in output pixels",
    "uniform float uMinify;  // 0..1",
    "uniform float uRidge;   // 0..1",
    "uniform float uLens;    // 1 = draw the round acrylic lens",
    "uniform float uMirror;  // 1 = mirror (front camera)",
    "uniform float uRaw;     // 1 = plain camera (compare)",
    "",
    "// Output pixel -> video uv, 'cover' fit; outside the video returns uv outside 0..1.",
    "vec2 coverUV(vec2 p){",
    "  vec2 c=uRes*0.5;",
    "  float s=max(uRes.x/uVid.x,uRes.y/uVid.y);",
    "  vec2 uv=(p-c)/(uVid*s)+0.5;",
    "  if(uMirror>0.5) uv.x=1.0-uv.x;",
    "  uv.y=1.0-uv.y;",
    "  return uv;",
    "}",
    "// Concave (diverging) lens: the view is reduced and slightly compressed towards the rim.",
    "vec2 concave(vec2 p){",
    "  vec2 c=uRes*0.5; float m=min(uRes.x,uRes.y);",
    "  vec2 d=(p-c)/m; float r2=dot(d,d);",
    "  float k=(1.0+0.85*uMinify)*(1.0+0.55*uMinify*r2);",
    "  return c+d*k*m;",
    "}",
    "vec3 tap(vec2 p){",
    "  vec2 uv=coverUV(concave(p));",
    "  vec2 o=clamp(uv,0.0,1.0);",
    "  vec3 col=texture2D(uTex,o).rgb;",
    "  // Outside the camera's field the acrylic shows only a dim, smeared edge.",
    "  float out_=length(max(abs(uv-0.5)-0.5,0.0));",
    "  return col*exp(-out_*18.0)+vec3(0.05,0.055,0.07)*(1.0-exp(-out_*18.0));",
    "}",
    "void main(){",
    "  vec2 p=uOrigin+vec2(v.x,1.0-v.y)*uView;",
    "  if(uRaw>0.5){",
    "    vec2 uv=coverUV(p);",
    "    gl_FragColor=vec4(texture2D(uTex,clamp(uv,0.0,1.0)).rgb,1.0); return;",
    "  }",
    "  float cell=max(uCell,2.0);",
    "  vec2 id=floor(p/cell);",
    "  vec2 f=fract(p/cell);",
    "  vec2 o=id*cell;",
    "  // Back layer: the whole cell averaged (4x4 taps, in linear light so colours stay true).",
    "  vec3 cellCol=vec3(0.0);",
    "  for(int i=0;i<4;i++){for(int j=0;j<4;j++){",
    "    vec3 t=tap(o+(vec2(float(i),float(j))+0.5)/4.0*cell); cellCol+=t*t;",
    "  }}",
    "  cellCol=sqrt(cellCol/16.0);",
    "  // Front layer: a vertical streak through this sub-column (4 taps down the cell).",
    "  float sub=(floor(f.x*3.0)+0.5)/3.0*cell;",
    "  vec3 colStreak=vec3(0.0);",
    "  for(int j=0;j<4;j++){ colStreak+=tap(vec2(o.x+sub,o.y+(float(j)+0.5)/4.0*cell)); }",
    "  colStreak/=4.0;",
    "  vec3 col=mix(cellCol,colStreak,0.14*uRidge);",
    "  // Crossed cylindrical ridges: each cell is a small pillow-shaped lenslet.",
    "  float sx=1.0-0.16*uRidge*pow(abs(f.x-0.5)*2.0,3.0);",
    "  float sy=1.0-0.16*uRidge*pow(abs(f.y-0.5)*2.0,3.0);",
    "  col*=sx*sy;",
    "  float spec=exp(-pow((f.x-0.30)/0.09,2.0))*0.6+exp(-pow((f.y-0.28)/0.09,2.0))*0.4;",
    "  col+=spec*0.07*uRidge*(0.35+0.65*dot(col,vec3(0.3,0.5,0.2)));",
    "  // Seams between the crossed ridges: a thin, crisp line (about one screen pixel).",
    "  float edge=min(min(f.x,1.0-f.x),min(f.y,1.0-f.y))*cell;",
    "  col*=mix(1.0-0.5*uRidge,1.0,smoothstep(0.35*uPx,1.0*uPx,edge));",
    "  // Clear, crisp acrylic: a touch more contrast and colour, a very faint cool cast.",
    "  float g=dot(col,vec3(0.299,0.587,0.114));",
    "  col=mix(vec3(g),col,1.18);",
    "  col=(col-0.5)*1.08+0.5;",
    "  col=col*0.985+vec3(0.004,0.007,0.012);",
    "  if(uLens>0.5){",
    "    vec2 c=uRes*0.5; float R=0.4888*min(uRes.x,uRes.y);",
    "    float r=length(p-c);",
    "    // Outside the lens: the plain world, dimmed and softened.",
    "    vec2 uv=clamp(coverUV(p),0.0,1.0); vec2 px=1.0/uVid*6.0*uPx;",
    "    vec3 w=(texture2D(uTex,uv).rgb*2.0+texture2D(uTex,uv+vec2(px.x,0.)).rgb+texture2D(uTex,uv-vec2(px.x,0.)).rgb",
    "           +texture2D(uTex,uv+vec2(0.,px.y)).rgb+texture2D(uTex,uv-vec2(0.,px.y)).rgb)/6.0;",
    "    w=w*0.26;",
    "    float inside=1.0-smoothstep(R-0.75*uPx,R+0.75*uPx,r);",
    "    // Polished acrylic rim: a bright edge with a soft inner shadow.",
    "    float rim=exp(-pow((r-R)/(1.5*uPx),2.0));",
    "    float inner=smoothstep(R-R*0.12,R,r)*inside;",
    "    col*=1.0-0.35*inner;",
    "    col=mix(w,col,inside)+vec3(0.85,0.9,1.0)*rim*0.55;",
    "  }",
    "  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);",
    "}",
  ].join("\n");

  var gl, prog, tex, loc = {};

  function initGL() {
    gl = canvas.getContext("webgl", { preserveDrawingBuffer: true, antialias: false, alpha: false }) ||
         canvas.getContext("experimental-webgl", { preserveDrawingBuffer: true });
    if (!gl) return false;
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ["uTex", "uRes", "uView", "uOrigin", "uPx", "uVid", "uCell", "uMinify", "uRidge", "uLens", "uMirror", "uRaw"].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(loc.uTex, 0);
    return true;
  }

  function cssSize() { return { w: canvas.clientWidth || window.innerWidth, h: canvas.clientHeight || window.innerHeight }; }

  // Draws the frame (full size w x h device pixels, cellScale device px per CSS px).
  // crop = {x, y, w, h} draws only that part of the frame into the canvas (photos).
  function draw(w, h, cellScale, crop) {
    var c = crop || { x: 0, y: 0, w: w, h: h };
    if (canvas.width !== c.w || canvas.height !== c.h) { canvas.width = c.w; canvas.height = c.h; }
    gl.viewport(0, 0, c.w, c.h);
    if (video.readyState >= 2) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.uniform2f(loc.uRes, w, h);
    gl.uniform2f(loc.uView, c.w, c.h);
    gl.uniform2f(loc.uOrigin, c.x, c.y);
    gl.uniform1f(loc.uPx, cellScale);
    gl.uniform2f(loc.uVid, video.videoWidth || w, video.videoHeight || h);
    gl.uniform1f(loc.uCell, state.cell * cellScale);
    gl.uniform1f(loc.uMinify, state.minify / 100);
    gl.uniform1f(loc.uRidge, state.ridge / 100);
    gl.uniform1f(loc.uLens, state.lens ? 1 : 0);
    gl.uniform1f(loc.uMirror, state.facing === "user" ? 1 : 0);
    gl.uniform1f(loc.uRaw, state.raw ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var running = false;
  function frame() {
    if (!capturing && !document.hidden) {
      var s = cssSize();
      draw(Math.round(s.w * dpr), Math.round(s.h * dpr), dpr);
    }
    requestAnimationFrame(frame);
  }
  function startLoop() { if (!running) { running = true; requestAnimationFrame(frame); } }

  // ---------------------------------------------------------------- camera
  function stopStream() {
    if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); });
    state.stream = null;
  }
  function startCamera() {
    stopStream();
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: state.facing }, width: { ideal: 2560 }, height: { ideal: 1440 } },
    }).then(function (stream) {
      state.stream = stream;
      video.srcObject = stream;
      return video.play();
    });
  }

  // ---------------------------------------------------------------- capture
  var capturing = false;
  function stamp() {
    var d = new Date(), z = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + "-" + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
  }
  function capture() {
    if (capturing || video.readyState < 2) return;
    capturing = true;
    $("flash").classList.add("on");
    setTimeout(function () { $("flash").classList.remove("on"); }, 60);
    var s = cssSize();
    var maxDim = Math.min(gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0], gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 4096);
    var scale, crop = null, w, h;
    if (state.lens) {
      // The photo is the square around the lens, 2048 px (less only if the GPU cannot).
      var sideCss = Math.min(s.w, s.h) * 0.4888 * 2 * 1.08;
      sideCss = Math.min(sideCss, Math.min(s.w, s.h));
      var side = Math.min(2048, maxDim);
      scale = side / sideCss;
      w = Math.round(s.w * scale); h = Math.round(s.h * scale);
      crop = { x: Math.round((w - side) / 2), y: Math.round((h - side) / 2), w: side, h: side };
    } else {
      // Full frame in the screen's shape, long side 3000 px (or what the GPU allows).
      scale = Math.min(3000, maxDim) / Math.max(s.w, s.h);
      w = Math.round(s.w * scale); h = Math.round(s.h * scale);
    }
    draw(w, h, scale, crop);
    var out = canvas;
    out.toBlob(function (blob) {
      capturing = false;
      if (!blob) { alert("拍照失败，请再试一次"); return; }
      var file = new File([blob], "pixel-lens-" + stamp() + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
      showResult(file);
    }, "image/jpeg", 0.92);
  }

  function showResult(file) {
    if (state.lastUrl) URL.revokeObjectURL(state.lastUrl);
    state.lastFile = file;
    state.lastUrl = URL.createObjectURL(file);
    $("photo").src = state.lastUrl;
    $("thumb").style.backgroundImage = "url(" + state.lastUrl + ")";
    $("thumb").disabled = false;
    $("saveHint").textContent = saveHintText();
    $("result").hidden = false;
  }

  var ua = navigator.userAgent;
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  function canShareFile(file) {
    try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { return false; }
  }
  function saveHintText() {
    var f = state.lastFile;
    if (f && canShareFile(f)) {
      if (isIOS) return "点「保存到相册」后，在弹出的菜单里选「存储图像」，照片就会存进「照片」App。";
      if (isAndroid) return "点「保存到相册」后，选「相册」「图库」或「Google 相册」即可保存。";
      return "点「保存到相册」后，在弹出的菜单里选择保存位置。";
    }
    if (isIOS) return "也可以长按上面的照片，选「添加到照片」。";
    return "照片会下载到本机，在相册的「下载」文件夹里可以找到。";
  }
  function save() {
    var f = state.lastFile;
    if (!f) return;
    if (canShareFile(f)) {
      navigator.share({ files: [f], title: "像素镜照片" }).catch(function (e) {
        if (e && e.name !== "AbortError") download(f);
      });
    } else {
      download(f);
    }
  }
  function download(f) {
    var a = document.createElement("a");
    a.href = state.lastUrl;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---------------------------------------------------------------- UI
  function bindRange(id) {
    var input = $(id), out = $(id + "Out");
    input.value = state[id];
    out.textContent = state[id];
    input.addEventListener("input", function () {
      state[id] = Number(input.value);
      out.textContent = input.value;
      persist();
    });
  }
  ["cell", "minify", "ridge"].forEach(bindRange);

  function setLens(on) {
    state.lens = on;
    $("lensBtn").setAttribute("aria-pressed", on ? "true" : "false");
    persist();
  }
  setLens(state.lens);
  $("lensBtn").addEventListener("click", function () { setLens(!state.lens); });

  $("flipBtn").addEventListener("click", function () {
    state.facing = state.facing === "user" ? "environment" : "user";
    startCamera().catch(function () {
      state.facing = state.facing === "user" ? "environment" : "user";
      startCamera();
    });
  });

  var cmp = $("compareBtn");
  function rawOn(e) { e.preventDefault(); state.raw = true; cmp.classList.add("active"); }
  function rawOff() { state.raw = false; cmp.classList.remove("active"); }
  cmp.addEventListener("pointerdown", rawOn);
  ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { cmp.addEventListener(n, rawOff); });

  $("shutter").addEventListener("click", capture);
  document.addEventListener("keydown", function (e) {
    if ((e.code === "Space" || e.code === "Enter") && $("result").hidden && !$("top").hidden) { e.preventDefault(); capture(); }
  });
  $("saveBtn").addEventListener("click", save);
  $("againBtn").addEventListener("click", function () { $("result").hidden = true; });
  $("thumb").addEventListener("click", function () { if (state.lastFile) $("result").hidden = false; });

  function showError(msg) {
    var el = $("startError");
    el.textContent = msg;
    el.hidden = false;
  }

  $("startBtn").addEventListener("click", function () {
    if (!window.isSecureContext) { showError("需要用 https:// 打开这个网页才能使用相机。"); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { showError("这个浏览器不支持网页相机，请换用手机自带浏览器、Chrome 或 Safari。"); return; }
    try {
      if (!gl && !initGL()) { showError("这个浏览器不支持 WebGL，无法实时处理画面。"); return; }
    } catch (e) { showError("显卡初始化失败：" + e.message); return; }
    $("startBtn").disabled = true;
    startCamera().then(function () {
      $("start").hidden = true;
      ["top", "controls", "bottom"].forEach(function (id) { $(id).hidden = false; });
      startLoop();
    }).catch(function (e) {
      $("startBtn").disabled = false;
      var name = e && e.name;
      if (name === "NotAllowedError" || name === "SecurityError") showError("没有拿到相机权限。请在浏览器的网站设置里允许使用相机，然后刷新页面。");
      else if (name === "NotFoundError" || name === "OverconstrainedError") showError("没有找到可用的摄像头。");
      else if (name === "NotReadableError") showError("摄像头正被别的 App 占用，请关闭它后再试。");
      else showError("打开相机失败：" + (e && e.message || e));
    });
  });

  document.addEventListener("visibilitychange", function () {
    // Release the camera in the background; take it again when the page comes back.
    if (document.hidden) stopStream();
    else if (!$("top").hidden) startCamera().catch(function () { /* user can tap flip to retry */ });
  });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(function () { /* optional */ });
  }
})();
