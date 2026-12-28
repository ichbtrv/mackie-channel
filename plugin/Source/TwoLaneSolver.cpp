#include "TwoLaneSolver.h"
#include "SolverMath.h"

#include <algorithm>
#include <cassert>
#include <cmath>
#include <iterator>
#include <stdexcept>
#include <string>

namespace mackie
{

#if COLOURBOX_TWO_LANES

typedef double V __attribute__ ((ext_vector_type (2)));
typedef long Mask __attribute__ ((ext_vector_type (2)));

static inline V both (double a) { return (V) { a, a }; }
static inline V vabs (V a) { return (V) vabsq_f64 ((float64x2_t) a); }
static inline V pick (Mask m, V a, V b) { return (V) vbslq_f64 ((uint64x2_t) m, (float64x2_t) a, (float64x2_t) b); }
static inline bool any (Mask m) { return vmaxvq_u32 ((uint32x4_t) m) != 0; }
static inline Mask maskOf (const bool on[2]) { return (Mask) { on[0] ? -1 : 0, on[1] ? -1 : 0 }; }

// Two circuits built from the same netlist code, with the same matrices but their own RVg.
// Each function named as in Circuit is its twin, for both sides at once.
class TwoLaneCircuit
{
public:
    TwoLaneCircuit (Circuit& left, Circuit& right) : side { &left, &right }, c (left), m (c.m), r (c.r), q (c.q), o (c.o)
    {
        if (m > maxPorts) throw std::runtime_error ("the two-lane solver takes " + std::to_string (maxPorts) + " device ports and this circuit has " + std::to_string (m) + ": raise maxPorts");
        if (! c.TA.empty()) throw std::runtime_error ("the two-lane solver has no triode: run this circuit's sides one after the other");
        const int sizes[] = { r, m, o, r, r, q, m * m, m, r + q + m, m, m, m, 2 * m, m, m, m, m, m, m, m };
        V** arrays[] = { &J, &v, &y, &vr, &physI, &uPrev, &jac, &invPiv, &z, &p, &f, &i, &dI, &dx, &f1, &v0, &sx, &vDone, &iDone, &vSave };
        static_assert (std::size (sizes) == std::size (arrays));
        size_t total = 0; for (int n : sizes) total += (size_t) n;
        memory.assign (total, both (0));
        V* at = memory.data(); for (size_t k = 0; k < std::size (sizes); k++) { *arrays[k] = at; at += sizes[k]; }
    }

    bool solves (const Circuit& l) const { return side[0] == &l; }

    void load() { load (0); load (1); }
    void store() { store (0); store (1); }

    void step (const V* u)
    {
        std::copy (v, v + m, vSave);
        bool ok[2]; solvePorts (u, ok);
        for (int l = 0; l < 2; l++) if (! ok[l])
        {
            double us[maxInputs]; for (int k = 0; k < q; k++) us[k] = u[k][l];
            for (int k = 0; k < m; k++) v[k][l] = vSave[k][l];
            store (l); side[l]->vSave = side[l]->v;
            side[l]->subSteps (us, 0);
        }
        finish (u);
        for (int l = 0; l < 2; l++) if (! ok[l]) load (l);
    }

    const V& output (int index) const { return y[index]; }

private:
    static constexpr int maxPorts = 16, maxInputs = 4;

    template <typename Move> void eachState (Circuit& s, Move move)
    {
        move (J, s.J); move (v, s.v); move (y, s.y); move (vr, s.vr); move (physI, s.physI); move (uPrev, s.uPrev);
        if (s.factored) { move (jac, s.jac); move (invPiv, s.invPiv); }
    }
    void load (int l) { eachState (*side[l], [l] (V* lanes, std::vector<double>& x) { for (size_t k = 0; k < x.size(); k++) lanes[k][l] = x[k]; }); }
    void store (int l) { eachState (*side[l], [l] (V* lanes, std::vector<double>& x) { for (size_t k = 0; k < x.size(); k++) x[k] = lanes[k][l]; }); }

    static void sparseMul (const Circuit::Sparse& S, const V* zz, V* out)
    {
        const int* ptr = S.ptr.data(); const int* col = S.col.data(); const double* val = S.val.data();
        for (int k = 0; k < S.rows; k++)
        {
            V s = both (0);
            for (int e = ptr[k], end = ptr[k + 1]; e < end; e++) s += both (val[e]) * zz[col[e]];
            out[k] = s;
        }
    }

    static void junction (V x, V& value, V& slope)
    {
        if (! any (~(x < both (80)))) { slope = value = (V) jsmath::exp ((float64x2_t) x); return; }
        for (int l = 0; l < 2; l++) { const double a = x[l]; value[l] = a < 80 ? jsmath::exp (a) : EXP80 * (1 + a - 80); slope[l] = a < 80 ? value[l] : EXP80; }
    }

    void evalDevices()
    {
        const V one = both (1), vt = both (VT), leak = both (1e-12);
        const double* QA = c.QA.data();
        for (size_t n = 0; n < c.QA.size(); n += 5)
        {
            const int pp = (int) QA[n]; const V Is = both (QA[n + 1]), Bf = both (QA[n + 2]), Br = both (QA[n + 3]), Vaf = both (QA[n + 4]);
            const V v2 = v[pp + 1];
            V e1, e2, d1, d2; junction (v[pp] / vt, e1, d1); junction (v2 / vt, e2, d2);
            const V gf = Is * d1 / vt, gr = Is * d2 / vt;
            const V ea = one - v2 / Vaf;
            const V icc = Is * (e1 - e2);
            const V ibf = both (QA[n + 1] / QA[n + 2]) * (e1 - one), ibr = both (QA[n + 1] / QA[n + 3]) * (e2 - one);
            const V ic = icc * ea - ibr;
            i[pp] = ic + ibf + ibr; i[pp + 1] = -ic;
            const V dic1 = gf * ea, dic2 = -gr * ea - icc / Vaf - gr / Br;
            dI[2 * pp] = dic1 + gf / Bf; dI[2 * pp + 1] = dic2 + gr / Br;
            dI[2 * pp + 2] = -dic1; dI[2 * pp + 3] = -dic2;
        }
        for (size_t n = 0; n < c.DA.size(); n += 3)
        {
            const int pp = (int) c.DA[n]; const V Is = both (c.DA[n + 1]), nvt = both (c.DA[n + 2]);
            V e, d; junction (v[pp] / nvt, e, d);
            i[pp] = Is * (e - one); dI[2 * pp] = Is * d / nvt + leak;
        }
        for (size_t n = 0; n < c.RVs.size(); n++) { const int pp = c.RVs[n].p; const V g = (V) { side[0]->RVg[n], side[1]->RVg[n] }; i[pp] = g * v[pp]; dI[2 * pp] = g; }
        for (size_t n = 0; n < c.CA.size(); n += 3)
        {
            const int pp = (int) c.CA[n]; const V a = (v[pp] - both (c.CA[n + 1])) / both (CLAMP_W), b = (both (c.CA[n + 2]) - v[pp]) / both (CLAMP_W);
            i[pp] = both (0); dI[2 * pp] = leak;
            if (! any (~((a < both (-30)) & (b < both (-30))))) continue;
            for (int l = 0; l < 2; l++)
            {
                const double al = a[l], bl = b[l]; if (al < -30 && bl < -30) continue;
                i[pp][l] = CLAMP_G * CLAMP_W * (softplus (al) - softplus (bl)); dI[2 * pp][l] = CLAMP_G * (sigmoid (al) + sigmoid (bl)) + 1e-12;
            }
        }
    }

    template <int M> void residual (V* fo)
    {
        evalDevices();
        const int n = M ? M : m; const double* K = c.K.data();
        for (int k = 0; k < n; k++)
        {
            const double* Kk = K + k * n; V s0 = both (0), s1 = both (0); int j = 0;
            for (; j + 1 < n; j += 2) { s0 += both (Kk[j]) * i[j]; s1 += both (Kk[j + 1]) * i[j + 1]; }
            if (j < n) s0 += both (Kk[j]) * i[j];
            fo[k] = v[k] - p[k] - (s0 + s1);
        }
    }

    template <typename Number, typename At> void jacobian (Number* A, int n, At at) const
    {
        const double* K = c.K.data();
        std::fill (A, A + n * n, Number (0.0)); for (int k = 0; k < n; k++) A[k * n + k] = Number (1.0);
        for (const auto& d : c.devs)
        {
            const int p0 = d.p, w = d.k == Circuit::Dev::Qd ? 2 : 1;
            for (int a = 0; a < w; a++) for (int b = 0; b < w; b++)
            {
                const Number g = at (2 * (p0 + b) + a); const int col = p0 + a, from = p0 + b;
                for (int k = 0; k < n; k++) A[k * n + col] -= Number (K[k * n + from]) * g;
            }
        }
    }

    template <int M> void factorOne (int l)
    {
        const int n = M ? M : m; Circuit& s = *side[l]; double* A = s.jac.data();
        jacobian (A, n, [&] (int k) { return dI[k][l]; });
        luFactor (A, n, s.perm.data(), s.invPiv.data());
        for (int k = 0; k < n * n; k++) jac[k][l] = A[k];
        for (int k = 0; k < n; k++) invPiv[k][l] = s.invPiv[(size_t) k];
        s.factored = true;
    }

    template <int M> void factorBoth()
    {
        const int n = M ? M : m; V* A = jac; int* perm[2] = { side[0]->perm.data(), side[1]->perm.data() };
        jacobian (A, n, [&] (int k) { return dI[k]; });
        for (int l = 0; l < 2; l++) for (int k = 0; k < n; k++) perm[l][k] = k;
        for (int k = 0; k < n; k++)
        {
            V best = vabs (A[k * n + k]); Mask row = (Mask) { k, k };
            for (int below = k + 1; below < n; below++) { const V a = vabs (A[below * n + k]); const Mask more = a > best; best = pick (more, a, best); row = (more & (Mask) { below, below }) | (~more & row); }
            for (int l = 0; l < 2; l++)
            {
                const int from = (int) row[l]; if (from == k) continue;
                for (int j = 0; j < n; j++) { const double t = A[k * n + j][l]; A[k * n + j][l] = A[from * n + j][l]; A[from * n + j][l] = t; }
                std::swap (perm[l][k], perm[l][from]);
            }
            V d = A[k * n + k]; d = pick ((d == both (0)) | (d != d), both (1e-30), d);
            A[k * n + k] = d; invPiv[k] = both (1) / d;
            for (int below = k + 1; below < n; below++)
            {
                const V g = A[below * n + k] / d; A[below * n + k] = g; if (! any (g != both (0))) continue;
                for (int j = k + 1; j < n; j++) A[below * n + j] -= g * A[k * n + j];
            }
        }
        side[0]->factored = side[1]->factored = true;
    }

    template <int M> void luSolve (V* b) const
    {
        const int n = M ? M : m; const V* A = jac; const int* perm[2] = { side[0]->perm.data(), side[1]->perm.data() };
        V x[maxPorts];
        for (int k = 0; k < n; k++) x[k] = (V) { b[perm[0][k]][0], b[perm[1][k]][1] };
        for (int k = 0; k < n; k++)
        {
            const V* Ak = A + k * n; V s0 = both (0), s1 = both (0); int j = 0;
            for (; j + 1 < k; j += 2) { s0 += Ak[j] * x[j]; s1 += Ak[j + 1] * x[j + 1]; }
            if (j < k) s0 += Ak[j] * x[j];
            x[k] = x[k] - (s0 + s1);
        }
        for (int k = n - 1; k >= 0; k--)
        {
            const V* Ak = A + k * n; V s0 = both (0), s1 = both (0); int j = k + 1;
            for (; j + 1 < n; j += 2) { s0 += Ak[j] * x[j]; s1 += Ak[j + 1] * x[j + 1]; }
            if (j < n) s0 += Ak[j] * x[j];
            x[k] = (x[k] - (s0 + s1)) * invPiv[k];
        }
        for (int k = 0; k < n; k++) b[k] = x[k];
    }

    void limitedStep (const double alpha[2], Mask on)
    {
        const V al = (V) { alpha[0], alpha[1] };
        for (int k = 0; k < m; k++)
        {
            V nv = v0[k] + al * dx[k]; const int t = c.lim[(size_t) k]; const double la = c.limA[(size_t) k], lb = c.limB[(size_t) k];
            if (t == 1 || t == 2)
            {
                const double vt = t == 1 ? VT : la;
                if (any (on & (nv > both (0.6)))) for (int l = 0; l < 2; l++) nv[l] = pnjlim (nv[l], v0[k][l], vt, 0.6);
            }
            else if (t == 3)
            {
                const double top = la + 2 * CLAMP_W, bottom = lb - 2 * CLAMP_W;
                const Mask over = (nv > both (top)) & (v0[k] < both (la + CLAMP_W)), under = (nv < both (bottom)) & (v0[k] > both (lb - CLAMP_W));
                nv = pick (over, both (top), pick (under, both (bottom), nv));
            }
            v[k] = pick (on, nv, v[k]);
        }
    }

    void converge (int l)
    {
        for (int k = 0; k < m; k++) { vDone[k][l] = v[k][l] + dx[k][l]; iDone[k][l] = i[k][l]; }
        for (const auto& d : c.devs)
        {
            const int pp = d.p; const double a1 = dx[pp][l];
            if (d.k != Circuit::Dev::Qd) { iDone[pp][l] += dI[2 * pp][l] * a1; continue; }
            const double a2 = dx[pp + 1][l];
            iDone[pp][l] += dI[2 * pp][l] * a1 + dI[2 * pp + 1][l] * a2; iDone[pp + 1][l] += dI[2 * pp + 2][l] * a1 + dI[2 * pp + 3][l] * a2;
        }
    }

    static void squares (const V* x, int n, double out[2])
    {
        V s = both (0); for (int k = 0; k < n; k++) s += x[k] * x[k];
        out[0] = s[0]; out[1] = s[1];
    }

    template <int M> void solve (const V* u, bool ok[2])
    {
        const int n = M ? M : m;
        enum { Direction, Try, Done } at[2] = { Direction, Direction };
        std::copy (J, J + r, z); std::copy (u, u + q, z + r);
        sparseMul (c.sP, z, p);
        if (c.clampsOnly)
        {
            for (int l = 0; l < 2; l++)
            {
                bool far = true;
                for (size_t k = 0; k < c.CA.size(); k += 3) { const double x = p[(int) c.CA[k]][l]; if (x > c.CA[k + 1] - 0.6 || x < c.CA[k + 2] + 0.6) far = false; }
                if (! far) continue;
                for (int k = 0; k < n; k++) { vDone[k][l] = p[k][l]; iDone[k][l] = 0; }
                side[l]->factored = false; at[l] = Done; ok[l] = true;
            }
        }
        if (at[0] != Done || at[1] != Done) residual<M> (f);
        const double tolm = c.tol * m;
        int it[2] = {}, tries[2] = {}; double alpha[2] = { 1, 1 }, ndx[2] = {}, ns[2];
        while (at[0] != Done || at[1] != Done)
        {
            bool refactor[2];
            for (int l = 0; l < 2; l++) refactor[l] = at[l] == Direction && ! side[l]->factored;
            if (refactor[0] && refactor[1]) factorBoth<M>(); else if (refactor[0]) factorOne<M> (0); else if (refactor[1]) factorOne<M> (1);
            const bool trying[2] = { at[0] == Try, at[1] == Try }; const Mask on = maskOf (trying);
            if (trying[0] || trying[1]) { limitedStep (alpha, on); residual<M> (f1); }
            for (int k = 0; k < n; k++) sx[k] = -pick (on, f1[k], f[k]);
            luSolve<M> (sx);
            squares (sx, n, ns);
            for (int l = 0; l < 2; l++)
            {
                if (at[l] == Done) continue;
                if (at[l] == Try)
                {
                    const bool accepted = ns[l] < ndx[l] * (1 - alpha[l] / 4) || ns[l] < tolm; double contract = 0;
                    if (accepted) contract = ns[l] / ndx[l];
                    else { alpha[l] *= 0.5; if (++tries[l] < 10) continue; }
                    for (int k = 0; k < n; k++) f[k][l] = f1[k][l];
                    at[l] = Direction;
                    const bool keep = accepted && ! (alpha[l] < 1 || contract > 1e-3);
                    if (! keep) side[l]->factored = false;
                    if (++it[l] >= Circuit::maxNewton) { at[l] = Done; ok[l] = false; continue; }
                    if (! keep) continue;
                }
                for (int k = 0; k < n; k++) dx[k][l] = sx[k][l];
                ndx[l] = ns[l];
                if (ndx[l] < tolm) { converge (l); side[l]->factored = true; at[l] = Done; ok[l] = true; continue; }
                for (int k = 0; k < n; k++) v0[k][l] = v[k][l];
                alpha[l] = 1; tries[l] = 0; at[l] = Try;
            }
        }
        std::copy (vDone, vDone + n, v); std::copy (iDone, iDone + n, i);
    }

    void solvePorts (const V* u, bool ok[2])
    {
        switch (m) { case 15: solve<15> (u, ok); break; case 10: solve<10> (u, ok); break; case 4: solve<4> (u, ok); break; default: solve<0> (u, ok); }
    }

    void finish (const V* u)
    {
        std::copy (J, J + r, z); std::copy (u, u + q, z + r); std::copy (i, i + m, z + r + q);
        sparseMul (c.sR, z, vr);
        sparseMul (c.sO, z, y);
        for (int k = 0; k < r; k++)
        {
            const Circuit::Reac& re = c.reac[(size_t) k]; const V g = both (re.g), vv = vr[k], two = both (2);
            physI[k] = g * vv + J[k];
            if (re.isC) J[k] = re.be ? -g * vv : -(two * g * vv + J[k]);
            else J[k] = re.be ? g * vv + J[k] : two * g * vv + J[k];
        }
        std::copy (u, u + q, uPrev);
    }

    Circuit* const side[2];
    const Circuit& c;
    const int m, r, q, o;
    std::vector<V> memory;
    V *J, *v, *y, *vr, *physI, *uPrev, *jac, *invPiv, *z, *p, *f, *i, *dI, *dx, *f1, *v0, *sx, *vDone, *iDone, *vSave;
};

StereoMackie::StereoMackie (MackieChannel& l, MackieChannel& r) : left (l), right (r) { if (! left.lite) prepare(); }

void StereoMackie::prepare()
{
    A = std::make_unique<TwoLaneCircuit> (*left.A, *right.A); B = std::make_unique<TwoLaneCircuit> (*left.B, *right.B); C = std::make_unique<TwoLaneCircuit> (*left.C, *right.C);
}

void StereoMackie::process (const float* const* in, float* const* out, int n)
{
    if (left.lite) { left.process (in[0], out[0], n); right.process (in[1], out[1], n); return; }
    left.applyPending(); right.applyPending();
    if (! A->solves (*left.A)) prepare();
    assert (left.driveNow == right.driveNow && left.driveMid == right.driveMid && left.slewCount == right.slewCount && left.p.drive == right.p.drive);
    MackieChannel* const sides[2] = { &left, &right };
    const bool mic = left.p.mic; bool gliding = left.driveNow != left.p.drive;
    V uA[4], uB[3], uC[3];
    for (int k = 0; k < 4; k++) uA[k] = both (left.uA[(size_t) k]);
    for (int k = 0; k < 3; k++) { uB[k] = both (left.uB[(size_t) k]); uC[k] = both (left.uC[(size_t) k]); }
    V pre = both (0), diff = both (0), eq = both (0), fader = both (0);
    const auto peak = [] (V& top, V a) { a = vabs (a); top = pick (a > top, a, top); };
    A->load(); B->load(); C->load();
    for (int s = 0; s < n; s++)
    {
        const double* up[2]; for (int l = 0; l < 2; l++) up[l] = sides[l]->ovs.up (in[l][s] * sides[l]->inGain);
        for (int k = 0; k < left.os; k++)
        {
            if (gliding)
            {
                bool rightGliding = true;
                const bool rebuild = left.glide (gliding); right.glide (rightGliding);
                if (rebuild) { left.A->setT (left.T); right.A->copyMatricesFrom (*left.A); }
                else { left.A->updateRV(); right.A->updateRV(); }
            }
            const V vin = (V) { up[0][k], up[1][k] };
            if (mic) { uA[0] = both (0.5) * vin; uA[1] = both (-0.5) * vin; } else { uA[0] = vin; uA[1] = both (0); }
            A->step (uA);
            peak (pre, A->output (left.ixHot)); peak (pre, A->output (left.ixCold));
            uB[0] = A->output (left.ixDiff); peak (diff, uB[0]);
            B->step (uB);
            peak (eq, B->output (left.ixPost)); peak (eq, B->output (left.ixMid)); peak (eq, B->output (left.ixVa));
            uC[0] = B->output (left.ixPost);
            C->step (uC);
            const V y = C->output (left.ixFader); peak (fader, y);
            left.osBuf[(size_t) k] = y[0]; right.osBuf[(size_t) k] = y[1];
        }
        for (int l = 0; l < 2; l++) out[l][s] = (float) (sides[l]->ovs.down (sides[l]->osBuf.data(), left.os) * sides[l]->outGain);
    }
    A->store(); B->store(); C->store();
    for (int l = 0; l < 2; l++)
    {
        Peaks& pk = sides[l]->peaks;
        pk.pre = std::max (pk.pre, pre[l]); pk.diff = std::max (pk.diff, diff[l]); pk.eq = std::max (pk.eq, eq[l]); pk.fader = std::max (pk.fader, fader[l]);
    }
}

#else

class TwoLaneCircuit {};
StereoMackie::StereoMackie (MackieChannel& l, MackieChannel& r) : left (l), right (r) {}
void StereoMackie::process (const float* const* in, float* const* out, int n) { left.process (in[0], out[0], n); right.process (in[1], out[1], n); }

#endif

StereoMackie::~StereoMackie() = default;

} // namespace mackie
