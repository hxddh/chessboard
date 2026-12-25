/*
 * The forward pass of Maia-3 (5M), in WebAssembly SIMD — written for this app
 * from the network's description (third_party/maia3/README.md); no library.
 *
 * 64 tokens, one a square. A token is the last eight positions' pieces on its
 * square (8 x 12 planes), then the mover's and the opponent's rating, each a
 * line between two learned vectors. Eight post-norm encoder layers whose
 * attention gets a bias made from the position itself (`gab`), then a
 * from x to move table and a bias per promotion piece.
 *
 * Weights arrive as scripts/export-maia3.py wrote them: float32, except the
 * large matrices, which are int8 with one float scale a row. init() unpacks
 * those straight into the layout mm() reads, so they are in memory once.
 *
 * Build: node scripts/build-human-net.mjs (the .wasm beside this file is
 * committed; test-human.mjs fails when the two stop belonging together).
 */
#include <wasm_simd128.h>

#define SQ 64
#define LAYERS 8
#define PLANES 96  /* 8 positions x 12 kinds of piece */
#define RATE 128   /* a rating's vector */
#define IN (PLANES + 2 * RATE)
#define GAB 64     /* width of the attention bias's own two layers */
#define MAXD 512

typedef unsigned long ul;
typedef v128_t v4;
#define EXPORT(n) __attribute__((export_name(n)))

/* --- memory: a bump allocator, nothing is ever freed ------------------- */

extern unsigned char __heap_base;
static ul top = 0;
EXPORT("alloc") void *alloc(ul n) {
  if (!top) top = ((ul)&__heap_base + 15) & ~15ul;
  ul p = top;
  top += (n + 15) & ~15ul;
  ul need = (top + 65535) >> 16, have = __builtin_wasm_memory_size(0);
  if (need > have && __builtin_wasm_memory_grow(0, need - have) == (ul)-1) return 0;
  return (void *)p;
}
#define floats(n) ((float *)alloc((ul)(n) * 4))

/* --- arithmetic --------------------------------------------------------- */

static inline float root(float x) { return __builtin_sqrtf(x); }
static inline v4 all(float x) { return wasm_f32x4_splat(x); }
static inline v4 mla(v4 a, v4 b, v4 c) { return wasm_f32x4_add(a, wasm_f32x4_mul(b, c)); }
static inline float sum4(v4 v) {
  return wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 1) + wasm_f32x4_extract_lane(v, 2) + wasm_f32x4_extract_lane(v, 3);
}

/* e^x, the Cephes polynomial */
static inline v4 vexp(v4 x) {
  static const float c[] = {1.3981999507e-3f, 8.3334519073e-3f, 4.1665795894e-2f, 1.6666665459e-1f, 5.0000001201e-1f, 1, 1};
  x = wasm_f32x4_max(x, all(-87));
  v4 n = wasm_f32x4_nearest(wasm_f32x4_mul(x, all(1.44269504f)));
  v4 r = wasm_f32x4_sub(wasm_f32x4_sub(x, wasm_f32x4_mul(n, all(0.693359375f))), wasm_f32x4_mul(n, all(-2.12194440e-4f)));
  v4 p = all(1.9875691500e-4f);
  for (int i = 0; i < 7; i++) p = mla(all(c[i]), p, r);
  return wasm_f32x4_mul(p, wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(n), wasm_i32x4_splat(127)), 23));
}

/* x * Phi(x); erf by Abramowitz & Stegun 7.1.26 (error under 1.5e-7). n is a multiple of 4. */
static void gelu(float *x, int n) {
  for (int i = 0; i < n; i += 4) {
    v4 v = wasm_v128_load(x + i), a = wasm_f32x4_mul(wasm_f32x4_abs(v), all(0.70710678f));
    v4 t = wasm_f32x4_div(all(1), mla(all(1), all(0.3275911f), a));
    v4 p = mla(all(-1.453152027f), all(1.061405429f), t);
    p = mla(all(1.421413741f), p, t);
    p = mla(all(-0.284496736f), p, t);
    p = mla(all(0.254829592f), p, t);
    /* half of 1 - |erf|: what Phi lacks of 1 for x > 0, and is for x < 0 */
    v4 tail = wasm_f32x4_mul(wasm_f32x4_mul(wasm_f32x4_mul(p, t), vexp(wasm_f32x4_neg(wasm_f32x4_mul(a, a)))), all(0.5f));
    v4 phi = wasm_v128_bitselect(tail, wasm_f32x4_sub(all(1), tail), wasm_f32x4_lt(v, all(0)));
    wasm_v128_store(x + i, wasm_f32x4_mul(v, phi));
  }
}

/* C[n x m] = A[n x k] * B, B in panels of eight columns; m a multiple of 8 */
static void mm(const float *A, int n, int k, const float *B, int m, float *C) {
  for (int j = 0; j < m; j += 8) {
    const float *P = B + (ul)j * k;
    int i = 0;
    for (; i + 4 <= n; i += 4) {
      const float *a0 = A + i * k, *a1 = a0 + k, *a2 = a1 + k, *a3 = a2 + k, *p = P;
      v4 c0 = all(0), c1 = c0, c2 = c0, c3 = c0, c4 = c0, c5 = c0, c6 = c0, c7 = c0;
      for (int q = 0; q < k; q++, p += 8) {
        v4 b0 = wasm_v128_load(p), b1 = wasm_v128_load(p + 4), x;
        x = wasm_v128_load32_splat(a0 + q); c0 = mla(c0, x, b0); c1 = mla(c1, x, b1);
        x = wasm_v128_load32_splat(a1 + q); c2 = mla(c2, x, b0); c3 = mla(c3, x, b1);
        x = wasm_v128_load32_splat(a2 + q); c4 = mla(c4, x, b0); c5 = mla(c5, x, b1);
        x = wasm_v128_load32_splat(a3 + q); c6 = mla(c6, x, b0); c7 = mla(c7, x, b1);
      }
      float *o = C + i * m + j;
      wasm_v128_store(o, c0); wasm_v128_store(o + 4, c1); o += m;
      wasm_v128_store(o, c2); wasm_v128_store(o + 4, c3); o += m;
      wasm_v128_store(o, c4); wasm_v128_store(o + 4, c5); o += m;
      wasm_v128_store(o, c6); wasm_v128_store(o + 4, c7);
    }
    for (; i < n; i++) {
      const float *a = A + i * k, *p = P;
      v4 c0 = all(0), c1 = c0;
      for (int q = 0; q < k; q++, p += 8) {
        v4 x = wasm_v128_load32_splat(a + q);
        c0 = mla(c0, x, wasm_v128_load(p)); c1 = mla(c1, x, wasm_v128_load(p + 4));
      }
      wasm_v128_store(C + i * m + j, c0); wasm_v128_store(C + i * m + j + 4, c1);
    }
  }
}

static void bias(float *C, int n, int m, const float *b) {
  for (int i = 0; i < n; i++) for (int j = 0; j < m; j++) C[i * m + j] += b[j];
}
static void layernorm(float *x, int n, int d, const float *w, const float *b) {
  for (int i = 0; i < n; i++, x += d) {
    float m = 0, v = 0;
    for (int j = 0; j < d; j++) m += x[j];
    m /= d;
    for (int j = 0; j < d; j++) { float t = x[j] - m; v += t * t; }
    v = 1 / root(v / d + 1e-5f);
    for (int j = 0; j < d; j++) x[j] = (x[j] - m) * v * w[j] + b[j];
  }
}
/* x = rmsnorm(x + y) */
static void add_norm(float *x, const float *y, int n, int d, const float *w) {
  for (int i = 0; i < n; i++, x += d, y += d) {
    float v = 0;
    for (int j = 0; j < d; j++) { x[j] += y[j]; v += x[j] * x[j]; }
    v = 1 / root(v / d + 1.1920929e-7f);
    for (int j = 0; j < d; j++) x[j] *= v * w[j];
  }
}

/* --- weights ------------------------------------------------------------ */

static const unsigned char *rd; /* the read position in the file */

static const float *vec(int n) { const float *p = (const float *)rd; rd += (ul)n * 4; return p; }

/* a matrix [outs x ins], int8 rows with a scale each, into mm()'s panels */
static float *mat(int outs, int ins) {
  const float *scale = vec(outs);
  const signed char *w = (const signed char *)rd;
  rd += ((ul)outs * ins + 3) & ~3ul;
  float *o = floats((ul)((outs + 7) & ~7) * ins);
  for (int j = 0; j < outs; j += 8)
    for (int q = 0; q < ins; q++)
      for (int t = 0; t < 8; t++)
        o[(ul)j * ins + q * 8 + t] = j + t < outs ? w[(ul)(j + t) * ins + q] * scale[j + t] : 0;
  return o;
}

static int D, H; /* width, heads */
static const float *rate_lo, *rate_hi, *token_b, *last_w, *last_b, *promo;
static float *token, *gab, *from, *to;
static struct {
  float *qkv, *o, *g1, *g2, *f1, *f2;
  const float *g1b, *n1w, *n1b, *g2b, *n2w, *n2b, *f1b, *f2b, *na, *nf;
} B[LAYERS];
static float *X, *Y, *Z, *Q, *A, *F, *S1, *S2, *GB, *K, *in, *out;

/* returns where the caller writes the board planes, or 0 when the file is not `size` long */
EXPORT("init") float *init(const unsigned char *file, ul size, int d, int h) {
  rd = file; D = d; H = h;
  if (D > MAXD || D % H || (D / H) % 8) return 0;
  rate_lo = vec(RATE); rate_hi = vec(RATE);
  token = mat(D, IN); token_b = vec(D);
  gab = mat(SQ * SQ, GAB);
  for (int i = 0; i < LAYERS; i++) {
    B[i].qkv = mat(3 * D, D); B[i].o = mat(D, D);
    B[i].g1 = mat(GAB, D); B[i].g1b = vec(GAB); B[i].n1w = vec(GAB); B[i].n1b = vec(GAB);
    B[i].g2 = mat(H * GAB, GAB); B[i].g2b = vec(H * GAB); B[i].n2w = vec(H * GAB); B[i].n2b = vec(H * GAB);
    B[i].f1 = mat(2 * D, D); B[i].f1b = vec(2 * D);
    B[i].f2 = mat(D, 2 * D); B[i].f2b = vec(D);
    B[i].na = vec(D); B[i].nf = vec(D);
  }
  last_w = vec(D); last_b = vec(D);
  from = mat(D, D); to = mat(D, D);
  promo = vec(4 * D);
  if ((ul)(rd - file) != size) return 0;
  in = floats(SQ * IN); X = floats(SQ * D); Y = floats(SQ * D); Q = floats(SQ * 3 * D);
  A = floats(SQ * SQ); F = floats(SQ * 2 * D); S1 = floats(GAB); S2 = floats(H * GAB);
  GB = floats(H * SQ * SQ); K = floats(SQ * SQ); Z = floats(SQ * SQ); out = floats(SQ * SQ + 256);
  return out ? in : 0;
}

/* --- the network --------------------------------------------------------- */

static void softmax_row(float *a, const float *g) {
  v4 mx = all(-1e30f), sum = all(0);
  for (int j = 0; j < SQ; j += 4) {
    v4 v = wasm_f32x4_add(wasm_v128_load(a + j), wasm_v128_load(g + j));
    wasm_v128_store(a + j, v);
    mx = wasm_f32x4_max(mx, v);
  }
  mx = wasm_f32x4_max(mx, wasm_i32x4_shuffle(mx, mx, 2, 3, 0, 1));
  mx = wasm_f32x4_max(mx, wasm_i32x4_shuffle(mx, mx, 1, 0, 3, 2));
  for (int j = 0; j < SQ; j += 4) {
    v4 v = vexp(wasm_f32x4_sub(wasm_v128_load(a + j), mx));
    wasm_v128_store(a + j, v);
    sum = wasm_f32x4_add(sum, v);
  }
  v4 z = all(1 / sum4(sum));
  for (int j = 0; j < SQ; j += 4) wasm_v128_store(a + j, wasm_f32x4_mul(wasm_v128_load(a + j), z));
}

static void attention(int l) {
  const int hd = D / H;
  /* the bias: the mean token through two small layers, then one table shared by every layer */
  for (int j = 0; j < D; j++) { float m = 0; for (int i = 0; i < SQ; i++) m += X[i * D + j]; Y[j] = m / SQ; }
  mm(Y, 1, D, B[l].g1, GAB, S1); bias(S1, 1, GAB, B[l].g1b); gelu(S1, GAB); layernorm(S1, 1, GAB, B[l].n1w, B[l].n1b);
  mm(S1, 1, GAB, B[l].g2, H * GAB, S2); bias(S2, 1, H * GAB, B[l].g2b); gelu(S2, H * GAB); layernorm(S2, 1, H * GAB, B[l].n2w, B[l].n2b);
  mm(S2, H, GAB, gab, SQ * SQ, GB);

  mm(X, SQ, D, B[l].qkv, 3 * D, Q);
  const float sc = 1 / root(hd);
  for (int h = 0; h < H; h++) {
    for (int i = 0; i < SQ; i++) {
      const float *row = Q + i * 3 * D + h * hd;
      for (int t = 0; t < hd; t++) { Z[i * hd + t] = row[t] * sc; K[(i / 8 * 8) * hd + t * 8 + i % 8] = row[D + t]; }
    }
    mm(Z, SQ, hd, K, SQ, A);
    for (int i = 0; i < SQ; i++) softmax_row(A + i * SQ, GB + (h * SQ + i) * SQ);
    for (int i = 0; i < SQ; i++) {
      const float *row = Q + i * 3 * D + 2 * D + h * hd;
      for (int j = 0; j < hd; j += 8) for (int t = 0; t < 8; t++) K[j * SQ + i * 8 + t] = row[j + t];
    }
    mm(A, SQ, SQ, K, hd, Z);
    for (int i = 0; i < SQ; i++) for (int t = 0; t < hd; t++) F[i * D + h * hd + t] = Z[i * hd + t];
  }
  mm(F, SQ, D, B[l].o, D, Y);
}

/* `mover` and `other` are ratings, 0..5000. Returns 64 x 64 from-to logits, then 8 x 8 x 4
   (from file, to file, q r b n). */
EXPORT("run") float *run(float mover, float other) {
  const float s = mover / 5000, o = other / 5000;
  for (int i = 0; i < SQ; i++) {
    float *p = in + i * IN + PLANES;
    for (int j = 0; j < RATE; j++) {
      p[j] = s * rate_lo[j] + (1 - s) * rate_hi[j];
      p[RATE + j] = o * rate_lo[j] + (1 - o) * rate_hi[j];
    }
  }
  mm(in, SQ, IN, token, D, X); bias(X, SQ, D, token_b);
  for (int l = 0; l < LAYERS; l++) {
    attention(l);
    add_norm(X, Y, SQ, D, B[l].na);
    mm(X, SQ, D, B[l].f1, 2 * D, F); bias(F, SQ, 2 * D, B[l].f1b); gelu(F, SQ * 2 * D);
    mm(F, SQ, 2 * D, B[l].f2, D, Y); bias(Y, SQ, D, B[l].f2b);
    add_norm(X, Y, SQ, D, B[l].nf);
  }
  layernorm(X, SQ, D, last_w, last_b);
  mm(X, SQ, D, from, D, Y); mm(X, SQ, D, to, D, F);
  const float sc = 1 / root(D);
  for (int i = 0; i < SQ; i++) for (int j = 0; j < SQ; j++) {
    float t = 0;
    for (int q = 0; q < D; q++) t += Y[i * D + q] * F[j * D + q];
    out[i * SQ + j] = t * sc;
  }
  float *c = out + SQ * SQ;
  for (int f = 0; f < 8; f++) for (int t = 0; t < 8; t++) for (int p = 0; p < 4; p++) {
    float b = 0;
    for (int q = 0; q < D; q++) b += F[(56 + t) * D + q] * promo[p * D + q];
    *c++ = out[(48 + f) * SQ + 56 + t] + b * root(D);
  }
  return out;
}
