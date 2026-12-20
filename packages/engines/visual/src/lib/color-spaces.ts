/**
 * Pure conversions from the CSS Color 4 color spaces to sRGB, so text colors that Chromium
 * reports as `oklch(...)`, `lab(...)` or `color(display-p3 ...)` can be measured like `rgb(...)`.
 *
 * Matrices and transfer functions follow the sample code in CSS Color 4, section 18
 * (https://www.w3.org/TR/css-color-4/#color-conversion-code). Every function here returns linear
 * or gamma-encoded sRGB channels in 0..1, possibly outside that range when the color is outside
 * the sRGB gamut; `toSrgb255` clips them.
 */

/** Three channels, in the order the color space names them. */
export type Triple = readonly [number, number, number];
type Matrix = readonly [Triple, Triple, Triple];

const mul = (m: Matrix, v: Triple): Triple => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

const signed = (v: number, f: (abs: number) => number): number => Math.sign(v) * f(Math.abs(v));

/** sRGB (and Display P3) transfer function: gamma-encoded to linear light. */
export const srgbToLinear = (v: number): number =>
  signed(v, (a) => (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4));

/** Linear light to gamma-encoded sRGB. */
export const linearToSrgb = (v: number): number =>
  signed(v, (a) => (a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055));

const XYZ_D65_TO_LINEAR_SRGB: Matrix = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];

/** Bradford chromatic adaptation from the D50 white point to D65. */
const D50_TO_D65: Matrix = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];

const LINEAR_P3_TO_XYZ_D65: Matrix = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0, 0.04511338185890264, 1.043944368900976],
];

const LINEAR_A98_TO_XYZ_D65: Matrix = [
  [573536 / 994567, 263643 / 1420810, 187206 / 994567],
  [591459 / 1989134, 6239551 / 9945670, 374601 / 4972835],
  [53769 / 1989134, 351524 / 4972835, 4929758 / 4972835],
];

const LINEAR_PROPHOTO_TO_XYZ_D50: Matrix = [
  [0.7977666449006423, 0.13518129740053308, 0.0313477341283922],
  [0.2880748288194013, 0.711835234241873, 0.00008993693872564],
  [0, 0, 0.8251046025104602],
];

const LINEAR_REC2020_TO_XYZ_D65: Matrix = [
  [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
  [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
  [0, 0.028072693049087428, 1.060985057710791],
];

/** The D50 reference white CIE Lab is relative to, in XYZ. */
const D50_WHITE: Triple = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];

/** XYZ relative to D65 to linear sRGB. */
export const xyzD65ToLinearSrgb = (xyz: Triple): Triple => mul(XYZ_D65_TO_LINEAR_SRGB, xyz);

/** XYZ relative to D50 to linear sRGB (Bradford-adapted to D65 first). */
export const xyzD50ToLinearSrgb = (xyz: Triple): Triple => xyzD65ToLinearSrgb(mul(D50_TO_D65, xyz));

/** CIE Lab (D50; L 0..100) to XYZ relative to D50. */
export function labToXyzD50([l, a, b]: Triple): Triple {
  const kappa = 24389 / 27;
  const epsilon = 216 / 24389;
  const f1 = (l + 16) / 116;
  const f0 = a / 500 + f1;
  const f2 = f1 - b / 200;
  const x = f0 ** 3 > epsilon ? f0 ** 3 : (116 * f0 - 16) / kappa;
  const y = l > kappa * epsilon ? f1 ** 3 : l / kappa;
  const z = f2 ** 3 > epsilon ? f2 ** 3 : (116 * f2 - 16) / kappa;
  return [x * D50_WHITE[0], y * D50_WHITE[1], z * D50_WHITE[2]];
}

/** Polar (lightness, chroma, hue in degrees) to rectangular (lightness, a, b): LCH and OkLCh. */
export function polarToRect([l, c, h]: Triple): Triple {
  const rad = (h * Math.PI) / 180;
  return [l, c * Math.cos(rad), c * Math.sin(rad)];
}

/** OkLab (L 0..1) to linear sRGB (Björn Ottosson's published matrices, as CSS Color 4 uses). */
export function oklabToLinearSrgb([l, a, b]: Triple): Triple {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** HSL (hue in degrees, saturation and lightness 0..1) to gamma-encoded sRGB 0..1. */
export function hslToSrgb([h, s, l]: Triple): Triple {
  const hue = ((h % 360) + 360) % 360;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** HWB (hue in degrees, whiteness and blackness 0..1) to gamma-encoded sRGB 0..1. */
export function hwbToSrgb([h, w, b]: Triple): Triple {
  if (w + b >= 1) {
    const gray = w / (w + b);
    return [gray, gray, gray];
  }
  const [r, g, bl] = hslToSrgb([h, 1, 0.5]);
  const scale = (v: number) => v * (1 - w - b) + w;
  return [scale(r), scale(g), scale(bl)];
}

/** The predefined RGB and XYZ spaces of `color()`, to linear sRGB. */
const PREDEFINED: Record<string, (v: Triple) => Triple> = {
  srgb: (v) => [srgbToLinear(v[0]), srgbToLinear(v[1]), srgbToLinear(v[2])],
  'srgb-linear': (v) => v,
  'display-p3': (v) =>
    xyzD65ToLinearSrgb(
      mul(LINEAR_P3_TO_XYZ_D65, [srgbToLinear(v[0]), srgbToLinear(v[1]), srgbToLinear(v[2])]),
    ),
  'a98-rgb': (v) => {
    const lin = (c: number) => signed(c, (a) => a ** (563 / 256));
    return xyzD65ToLinearSrgb(mul(LINEAR_A98_TO_XYZ_D65, [lin(v[0]), lin(v[1]), lin(v[2])]));
  },
  'prophoto-rgb': (v) => {
    const lin = (c: number) => signed(c, (a) => (a <= 16 / 512 ? a / 16 : a ** 1.8));
    return xyzD50ToLinearSrgb(mul(LINEAR_PROPHOTO_TO_XYZ_D50, [lin(v[0]), lin(v[1]), lin(v[2])]));
  },
  rec2020: (v) => {
    const alpha = 1.09929682680944;
    const beta = 0.018053968510807;
    const lin = (c: number) =>
      signed(c, (a) => (a < beta * 4.5 ? a / 4.5 : ((a + alpha - 1) / alpha) ** (1 / 0.45)));
    return xyzD65ToLinearSrgb(mul(LINEAR_REC2020_TO_XYZ_D65, [lin(v[0]), lin(v[1]), lin(v[2])]));
  },
  xyz: xyzD65ToLinearSrgb,
  'xyz-d65': xyzD65ToLinearSrgb,
  'xyz-d50': xyzD50ToLinearSrgb,
};

/** The color spaces `color()` accepts (CSS Color 4 predefined spaces). */
export const PREDEFINED_SPACES: ReadonlySet<string> = new Set(Object.keys(PREDEFINED));

/** Channels of a `color(<space> ...)` value (0..1, or XYZ) to linear sRGB; undefined for an unknown space. */
export function predefinedToLinearSrgb(space: string, v: Triple): Triple | undefined {
  return PREDEFINED[space]?.(v);
}

/**
 * Linear sRGB to 0..255 sRGB channels. A color outside the sRGB gamut is clipped per channel,
 * which is what an sRGB screenshot of it shows in Chromium closely enough for a contrast ratio.
 */
export function toSrgb255(linear: Triple): Triple {
  const enc = (v: number) => Math.max(0, Math.min(1, linearToSrgb(v))) * 255;
  return [enc(linear[0]), enc(linear[1]), enc(linear[2])];
}
