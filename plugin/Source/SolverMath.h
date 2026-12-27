// Constants and small functions of circuit-solver.ts that the one-circuit solver
// (MackieChannelCore.cpp) and the two-lane one (TwoLaneSolver.cpp) share.
#pragma once

#include "JsMath.h"

#include <cmath>

namespace mackie
{

inline constexpr double VT = 0.025852; // thermal voltage at 27 C
// Op-amp output swing limit inside the macromodel (see the JS).
inline constexpr double CLAMP_G = 0.1, CLAMP_W = 0.002;
inline constexpr double EXP80 = 5.54062238439351e34;

inline double softplus (double z) { return z > 30 ? z : z < -30 ? jsmath::exp (z) : jsmath::log1p (jsmath::exp (z)); }
inline double sigmoid (double z) { return z > 30 ? 1 : z < -30 ? jsmath::exp (z) : 1 / (1 + jsmath::exp (-z)); }

// SPICE junction voltage limiting
inline double pnjlim (double vnew, double vold, double vt, double vcrit)
{
    if (vnew > vcrit && std::abs (vnew - vold) > 2 * vt)
    {
        if (vold > 0) { const double arg = 1 + (vnew - vold) / vt; vnew = arg > 0 ? vold + vt * jsmath::log (arg) : vcrit; }
        else vnew = vt * jsmath::log (vnew / vt);
    }
    return vnew;
}

inline void luFactor (double* A, int n, int* perm, double* inv) // in place, partial pivoting; inv = 1 / the pivots
{
    for (int i = 0; i < n; i++) perm[i] = i;
    for (int c = 0; c < n; c++)
    {
        int p = c; double best = std::abs (A[c * n + c]);
        for (int r = c + 1; r < n; r++) { const double v = std::abs (A[r * n + c]); if (v > best) { best = v; p = r; } }
        if (p != c)
        {
            for (int j = 0; j < n; j++) { const double t = A[c * n + j]; A[c * n + j] = A[p * n + j]; A[p * n + j] = t; }
            const int t = perm[c]; perm[c] = perm[p]; perm[p] = t;
        }
        double d = A[c * n + c];
        if (d == 0 || std::isnan (d)) d = 1e-30; // JS: A[c*n+c] || 1e-30
        A[c * n + c] = d; inv[c] = 1 / d;
        for (int r = c + 1; r < n; r++)
        {
            const double f = A[r * n + c] / d; A[r * n + c] = f; if (f == 0) continue;
            for (int j = c + 1; j < n; j++) A[r * n + j] -= f * A[c * n + j];
        }
    }
}

} // namespace mackie
