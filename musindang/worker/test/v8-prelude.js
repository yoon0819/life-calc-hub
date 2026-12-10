/* V8(py-mini-racer)에서 Worker 코드를 돌리기 위한 최소 브라우저 흉내
   — TextEncoder/TextDecoder, btoa/atob, crypto.subtle(SHA-256·HMAC), fetch 가짜.
   외부 모듈이 없는 V8 이라 SHA-256·base64 를 직접 구현한다. */
(function () {
  'use strict';

  function rotr(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }

  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function sha256(bytes) {
    var l = bytes.length;
    var total = (((l + 9) >> 6) + 1) << 6;
    var buf = new Uint8Array(total);
    buf.set(bytes);
    buf[l] = 0x80;
    var dv = new DataView(buf.buffer);
    var bits = l * 8;
    dv.setUint32(total - 8, Math.floor(bits / 0x100000000));
    dv.setUint32(total - 4, bits >>> 0);

    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = new Uint32Array(64);
    for (var i = 0; i < total; i += 64) {
      for (var t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
      for (t = 16; t < 64; t++) {
        var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    var odv = new DataView(out.buffer);
    for (var j = 0; j < 8; j++) odv.setUint32(j * 4, H[j]);
    return out;
  }

  function hmacSha256(keyBytes, msgBytes) {
    var block = 64;
    var key = keyBytes;
    if (key.length > block) key = sha256(key);
    var padded = new Uint8Array(block);
    padded.set(key);
    var ipad = new Uint8Array(block), opad = new Uint8Array(block);
    for (var i = 0; i < block; i++) {
      ipad[i] = padded[i] ^ 0x36;
      opad[i] = padded[i] ^ 0x5c;
    }
    var inner = new Uint8Array(block + msgBytes.length);
    inner.set(ipad); inner.set(msgBytes, block);
    var innerHash = sha256(inner);
    var outer = new Uint8Array(block + 32);
    outer.set(opad); outer.set(innerHash, block);
    return sha256(outer);
  }

  function utf8(str) {
    var s = unescape(encodeURIComponent(String(str)));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function fromUtf8(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function base64(bytes) {
    var out = '', i;
    for (i = 0; i + 2 < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    var left = bytes.length - i;
    if (left === 1) {
      var n1 = bytes[i] << 16;
      out += B64[(n1 >> 18) & 63] + B64[(n1 >> 12) & 63] + '==';
    } else if (left === 2) {
      var n2 = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out += B64[(n2 >> 18) & 63] + B64[(n2 >> 12) & 63] + B64[(n2 >> 6) & 63] + '=';
    }
    return out;
  }

  function unbase64(str) {
    var s = String(str).replace(/[^A-Za-z0-9+/=]/g, '');
    var out = [];
    for (var i = 0; i < s.length; i += 4) {
      var a = B64.indexOf(s[i]), b = B64.indexOf(s[i + 1]), c = B64.indexOf(s[i + 2]), d = B64.indexOf(s[i + 3]);
      out.push((a << 2) | (b >> 4));
      if (c >= 0) out.push(((b & 15) << 4) | (c >> 2));
      if (d >= 0) out.push(((c & 3) << 6) | d);
    }
    return new Uint8Array(out);
  }

  function hex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return s;
  }


  /* URL · URLSearchParams — V8 에 없다. 우리가 쓰는 범위만 정확히 흉내 낸다. */
  globalThis.URL = function (raw) {
    var s = String(raw);
    var m = /^(https?:)\/\/([^\/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/.exec(s);
    if (!m) throw new TypeError('Invalid URL: ' + s);
    this.protocol = m[1];
    this.host = m[2];
    this.hostname = m[2].split(':')[0];
    this.port = m[2].indexOf(':') >= 0 ? m[2].split(':')[1] : '';
    this.pathname = m[3] || '/';
    this.search = m[4] || '';
    this.hash = m[5] || '';
  };
  globalThis.URL.prototype.toString = function () {
    return this.protocol + '//' + this.host + this.pathname + this.search + this.hash;
  };

  globalThis.URLSearchParams = function (init) {
    this.m = {};
    if (typeof init === 'string') {
      var q = init.replace(/^\?/, '');
      if (q) {
        var self = this;
        q.split('&').forEach(function (kv) {
          if (!kv) return;
          var i = kv.indexOf('=');
          var k = i < 0 ? kv : kv.slice(0, i);
          var v = i < 0 ? '' : kv.slice(i + 1);
          try { k = decodeURIComponent(k.replace(/\+/g, ' ')); v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) {}
          self.m[k] = v;
        });
      }
    } else if (init && typeof init === 'object') {
      for (var k in init) this.m[k] = String(init[k]);
    }
  };
  globalThis.URLSearchParams.prototype.get = function (k) {
    var v = this.m[String(k)];
    return v === undefined ? null : v;
  };
  globalThis.URLSearchParams.prototype.set = function (k, v) { this.m[String(k)] = String(v); };
  globalThis.URLSearchParams.prototype.append = function (k, v) { this.m[String(k)] = String(v); };
  globalThis.URLSearchParams.prototype.toString = function () {
    var out = [];
    for (var k in this.m) {
      if (this.m[k] === undefined) continue;
      out.push(encodeURIComponent(k) + '=' + encodeURIComponent(this.m[k]));
    }
    return out.join('&');
  };

  globalThis.TextEncoder = function () {};
  globalThis.TextEncoder.prototype.encode = utf8;
  globalThis.TextDecoder = function () {};
  globalThis.TextDecoder.prototype.decode = fromUtf8;
  globalThis.btoa = function (bin) {
    var arr = new Uint8Array(String(bin).length);
    for (var i = 0; i < arr.length; i++) arr[i] = String(bin).charCodeAt(i) & 0xff;
    return base64(arr);
  };
  globalThis.atob = function (b64) {
    var b = unbase64(b64), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return s;
  };

  globalThis.crypto = {
    getRandomValues: function (arr) {
      for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
      return arr;
    },
    subtle: {
      importKey: async function (fmt, data) { return { k: data }; },
      sign: async function (alg, key, data) { return hmacSha256(key.k, data); },
      digest: async function (alg, data) { return sha256(data); }
    }
  };

  globalThis.Headers = function (init) {
    this.m = {};
    if (init) for (var k in init) this.m[String(k).toLowerCase()] = init[k];
  };
  globalThis.Headers.prototype.get = function (k) { var v = this.m[String(k).toLowerCase()]; return v === undefined ? null : v; };
  globalThis.Headers.prototype.set = function (k, v) { this.m[String(k).toLowerCase()] = v; };

  globalThis.Response = function (body, init) {
    this.body = body;
    this.status = (init && init.status) || 200;
    this.headers = new Headers(init && init.headers);
  };
  globalThis.Response.prototype.text = async function () { return this.body == null ? '' : String(this.body); };
  globalThis.Response.prototype.json = async function () { return JSON.parse(this.body == null ? 'null' : String(this.body)); };

  globalThis.AbortController = function () { this.signal = {}; };
  globalThis.AbortController.prototype.abort = function () {};
  globalThis.setTimeout = function () { return 0; };
  globalThis.clearTimeout = function () {};

  /* 나이스페이 승인/취소 API 가짜 — 동작은 테스트가 __np 로 바꾼다 */
  globalThis.__np = { approveAmount: null, resultCode: '0000', status: 'paid' };
  globalThis.__calls = [];

  globalThis.fetch = async function (url, init) {
    init = init || {};
    var body = {};
    try { body = JSON.parse(init.body || '{}'); } catch (e) { body = {}; }
    var auth = (init.headers && (init.headers.authorization || init.headers.Authorization)) || '';
    __calls.push({ url: String(url), body: body, auth: auth });

    var u = String(url);
    var out;
    if (/\/cancel$/.test(u)) {
      out = { resultCode: '0000', resultMsg: '취소 성공', status: 'cancelled', amount: body.amount };
    } else {
      var amount = (__np.approveAmount == null) ? body.amount : __np.approveAmount;
      out = {
        resultCode: __np.resultCode,
        resultMsg: __np.resultCode === '0000' ? 'ok' : '거절',
        status: __np.status,
        amount: amount,
        orderId: 'MDTESTORDER1',
        tid: u.split('/').pop()
      };
    }
    return {
      ok: __np.resultCode === '0000',
      status: 200,
      json: async function () { return out; },
      text: async function () { return JSON.stringify(out); }
    };
  };

  globalThis.__makeReq = function (url, opt) {
    opt = opt || {};
    var h = new Headers(opt.headers || {});
    var body = opt.body;
    return {
      method: opt.method || 'GET',
      url: url,
      headers: { get: function (k) { return h.get(k); } },
      text: async function () { return body == null ? '' : String(body); }
    };
  };

  globalThis.__sha256hex = function (s) { return hex(sha256(utf8(s))); };
})();
