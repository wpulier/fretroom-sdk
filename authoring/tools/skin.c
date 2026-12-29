// CPU skin kernels for whole hands. Use double arithmetic like JavaScript, round
// only at Float32Array writes, and keep the order of additions (including normals).
// No fast math, relaxed SIMD, or fused multiply-add.
typedef unsigned char u8;
typedef signed char i8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef double pair __attribute__((vector_size(16)));
#define EXPORT(name) __attribute__((export_name(#name)))
#define sqrt __builtin_sqrt
#define floor __builtin_floor
__attribute__((import_module("env"), import_name("exp"))) double exponential(double);

static double smooth(double x) {
    if (x <= 0)
        return 0;
    if (x >= 1)
        return 1;
    return x * x * (3 - 2 * x);
}

// Pack two rows together once per bone, rather than shuffling per influence.
typedef struct {
    pair a, b, c, t;
    double d, e, f, u;
} Bone;
static Bone bones[17];
EXPORT(turn) void turn(const double *m) {
    for (int i = 0; i < 17; i++, m += 12)
        bones[i] = (Bone){{m[0], m[4]}, {m[1], m[5]}, {m[2], m[6]}, {m[3], m[7]},
                          m[8],         m[9],         m[10],        m[11]};
}

EXPORT(carry)
void carry(int n, const float *p, const u16 *parents, const i8 *digit, const u32 *start,
           const u8 *bone, const float *weight, const float *offset, const double *arm,
           int mirror, float *pos, float *surface) {
    for (int i = 0; i < n; i++, p += 3, pos += 3, parents += 4) {
        int a = 3 * parents[0], b = 3 * parents[1], c = 3 * parents[2], d = 3 * parents[3];
#define place(t)                                                                             \
    (p[t] + ((double)offset[a + t] + offset[b + t] + offset[c + t] + offset[d + t]) * 0.25)
        double x = place(0), y = place(1), z = place(2);
        if (x < arm[0]) {
            x = arm[0] + (x - arm[0]) * arm[1];
            if (arm[4]) {
                if (x < arm[3])
                    x = arm[3] + 0.02 * (x - arm[3]);
                double by = 1 - 0.4 * smooth((arm[2] - x) / 26);
                y *= by;
                z *= by;
            }
        }
        pair xy = {0, 0};
        double Z = 0;
        for (u32 j = start[i]; j < start[i + 1]; j++) {
            const Bone *m = bones + bone[j];
            double w = weight[j];
            xy += w * (x * m->a + y * m->b + z * m->c + m->t);
            Z += w * (x * m->d + y * m->e + z * m->f + m->u);
        }
        pos[0] = xy[0];
        pos[1] = xy[1];
        pos[2] = mirror * Z;
        if (surface) {
            surface[0] = xy[0];
            surface[1] = xy[1];
            surface[2] = Z;
            surface[3] = 0;
            surface[4] = x;
            surface[5] = y;
            surface[6] = z;
            surface[7] = digit[i];
            surface += 8;
        }
    }
}

// Same horizon and finite round bars as shade.ts.
static double hides(const double *bar, int count, double X, double Y, double Z, double nx,
                    double ny, double nz, double sunk) {
    double hid = 0, first = (bar[0] - X) * nx + (bar[1] - Y) * ny + (bar[2] - Z) * nz;
    for (int i = 0; i < count; i++, bar += 8) {
        double wx = bar[3], wy = bar[4], wz = bar[5], length = bar[6], r = bar[7];
        double level = wx * nx + wy * ny + wz * nz, edge = -sunk * r;
        double from = first, last = first + length * level;
        first = last;
        if (from <= edge && last <= edge)
            continue;
        double tx = bar[0] - X, ty = bar[1] - Y, tz = bar[2] - Z;
        double start = tx * wx + ty * wy + tz * wz, high = from - start * level;
        double lo = from < edge ? (edge - high) / level : start;
        double hi = last < edge ? (edge - high) / level : start + length;
        double gap = tx * tx + ty * ty + tz * tz - start * start, least = 0.81 * r * r;
        double away = gap > least ? gap : least;
        double a = lo / sqrt(lo * lo + away), b = hi / sqrt(hi * hi + away),
               near = 1 / sqrt(away);
        double span = 0.6366 * (b - a) - 0.1366 * (b * b * b - a * a * a);
        double faces = span * high * near + (b * b - a * a) * 0.3183 * level;
        double wide = r * near < 1 ? r * near : 1, rim = sunk * wide * span;
        if (faces >= rim)
            hid += faces * wide;
        else if (faces > -rim)
            hid += (faces + rim) * (faces + rim) * wide / (4 * rim);
    }
    return hid;
}

EXPORT(light)
void light(int from, int end, const float *src, const i8 *flat, const u32 *start,
           const u8 *bone, const float *weight, const double *spine, const double *balls,
           const double *shares, double sunk, double least, double over, float *seen) {
    for (int i = from; i < end; i++) {
        const float *s = src + 8 * i;
        double x = s[4];
        if (x <= -100) {
            seen[i] = 1;
            continue;
        }
        double a = flat[4 * i], b = flat[4 * i + 1], c = flat[4 * i + 2];
        pair xy = {0, 0};
        double nz = 0;
        for (u32 j = start[i]; j < start[i + 1]; j++) {
            const Bone *m = bones + bone[j];
            double w = weight[j];
            xy += w * (a * m->a + b * m->b + c * m->c);
            nz += w * (a * m->d + b * m->e + c * m->f);
        }
        double inv = 1 / sqrt(xy[0] * xy[0] + xy[1] * xy[1] + nz * nz);
        double nx = xy[0] * inv, ny = xy[1] * inv;
        nz *= inv;
        double shade = 0, X = s[0], Y = s[1], Z = s[2];
        int digit = (int)floor(s[7]);
        for (int g = 0; g < 6; g++) {
            const double *ball = balls + 4 * g;
            double share = shares[6 * (digit + 1) + g];
            if (share &&
                (ball[0] - X) * nx + (ball[1] - Y) * ny + (ball[2] - Z) * nz > -ball[3])
                shade +=
                    share * hides(spine + 24 * g, g == 5 ? 1 : 3, X, Y, Z, nx, ny, nz, sunk);
        }
        shade *= smooth((x + 100) / 23) * (1 - flat[4 * i + 3] / 127.0);
        seen[i] = least + (1 - least) * exponential(-shade * (1 + over * shade));
    }
}
static double bounce(const double *c, double v) {
    double bright = ((v * c[0] + c[1]) * v + c[2]) * v;
    return bright > v ? bright : v;
}

EXPORT(paint)
void paint(int from, int end, int coarse, const float *src, const u16 *parents,
           const float *seen, const double *warmth, const u8 *nail, const float *root,
           const double *cubic, float *colors) {
    for (int k = from; k < end; k++) {
        const float *s = src + 8 * k;
        const u16 *p = parents + 4 * k;
        double digit = floor(s[7]), pale = (s[7] - digit) / 0.9;
        double v = k < coarse
                       ? seen[k]
                       : ((double)seen[p[0]] + seen[p[1]] + seen[p[2]] + seen[p[3]]) * 0.25;
        double warm = warmth[k], cool = warm < 0 ? warm : 0;
        double palm = 1 - smooth(((double)s[6] + 11) / 17);
        double bare =
            s[3] ? 1 - 0.6 * s[3] * (digit ? smooth(((double)s[4] - 20) / 25) : 1.0 - root[k])
                 : 1;
        double r = 0.548 + 0.02 * warm + 0.045 * cool + 0.03 * palm;
        double g = 0.282 - 0.062 * warm + 0.03 * cool + 0.008 * palm;
        double b = 0.2 - 0.036 * warm + 0.02 * cool + 0.022 * palm;
        double pg = 0.12, pb = 0.08;
        if (nail[k]) {
            double bed = nail[k] / 255.0;
            r += (0.61 - r) * bed;
            g += (0.335 - g) * bed;
            b += (0.28 - b) * bed;
            pg += (0.115 - pg) * bed;
            pb += (0.05 - pb) * bed;
        }
        colors[3 * k] = bare * r * bounce(cubic, v);
        colors[3 * k + 1] = bare * g * (bounce(cubic + 3, v) + pg * pale);
        colors[3 * k + 2] = bare * b * (bounce(cubic + 6, v) + pb * pale);
    }
}

// Add each face in index order. Each addition rounds independently, including
// contributions at shared vertices, just as in skinNormals.
EXPORT(normals)
void normals(int n, int corners, const u16 *index, const float *p, float *out) {
    for (int i = 0; i < 3 * n; i++)
        out[i] = 0;
    for (int i = 0; i < corners; i += 3) {
        int a = 3 * index[i], b = 3 * index[i + 1], c = 3 * index[i + 2];
        double ux = (double)p[b] - p[a], uy = (double)p[b + 1] - p[a + 1],
               uz = (double)p[b + 2] - p[a + 2];
        double vx = (double)p[c] - p[a], vy = (double)p[c + 1] - p[a + 1],
               vz = (double)p[c + 2] - p[a + 2];
        double x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        out[a] += x;
        out[a + 1] += y;
        out[a + 2] += z;
        out[b] += x;
        out[b + 1] += y;
        out[b + 2] += z;
        out[c] += x;
        out[c + 1] += y;
        out[c + 2] += z;
    }
    for (int i = 0; i < 3 * n; i += 3) {
        double x = out[i], y = out[i + 1], z = out[i + 2], len = x * x + y * y + z * z;
        double inv = 1 / sqrt(len > 0 ? len : 1);
        out[i] = x * inv;
        out[i + 1] = y * inv;
        out[i + 2] = z * inv;
    }
}
