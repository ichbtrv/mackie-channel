// Math.exp, Math.log, Math.log1p and Math.pow as V8 computes them (see JsMath.cpp).
#pragma once

// Two doubles at once, on the processors the two-lane solver supports (TwoLaneSolver.h).
// Build with COLOURBOX_TWO_LANES=0 to test the path the others take.
#ifndef COLOURBOX_TWO_LANES
 #if defined(__clang__) && defined(__aarch64__)
  #define COLOURBOX_TWO_LANES 1
 #else
  #define COLOURBOX_TWO_LANES 0
 #endif
#endif
#if COLOURBOX_TWO_LANES
 #include <arm_neon.h>
#endif

namespace mackie::jsmath
{
double exp (double x);
double log (double x);
double log1p (double x);
double pow (double x, double y);
#if COLOURBOX_TWO_LANES
// exp on two numbers, to the same bits. The general case of the one in JsMath.cpp, with its constants and order.
inline float64x2_t exp (float64x2_t x)
{
#pragma clang fp contract(on) // as in JsMath.cpp
    const float64x2_t size = vabsq_f64 (x);
    // from 1.5 ln2 (rounded up) to well inside the range where 2^k is a normal number
    if (vminvq_f64 (size) >= 1.04 && vmaxvq_f64 (size) < 707)
    {
        const double ln2HI = 6.93147180369123816490e-01, ln2LO = 1.90821492927058770002e-10, invln2 = 1.44269504088896338700e+00,
            P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05,
            P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;
        const float64x2_t half = vbslq_f64 (vdupq_n_u64 (0x8000000000000000ull), x, vdupq_n_f64 (0.5));
        const int64x2_t k = vcvtq_s64_f64 (invln2 * x + half);
        const float64x2_t kd = vcvtq_f64_s64 (k), hi = x - kd * ln2HI, lo = kd * ln2LO;
        x = hi - lo;
        const float64x2_t t = x * x;
        const float64x2_t twopk = vreinterpretq_f64_s64 (vshlq_n_s64 (vaddq_s64 (k, vdupq_n_s64 (1023)), 52));
        const float64x2_t c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
        const float64x2_t y = 1.0 - ((lo - (x * c) / (2.0 - c)) - hi);
        return y * twopk;
    }
    return float64x2_t { exp (x[0]), exp (x[1]) };
}
#endif
}
