/** Real PS1 video-mode resolutions. */
export const RESOLUTION_PRESETS: Record<string, [number, number]> = {
  '256x240': [256, 240],
  '320x240': [320, 240],
  '368x240': [368, 240],
  '512x240': [512, 240],
  '640x480': [640, 480],
};

/** Bits per channel. 5 = the PS1's 15-bit framebuffer. */
export const COLOR_DEPTHS: Record<string, number> = {
  '15-bit (PS1)': 5,
  '12-bit': 4,
  '9-bit': 3,
  '24-bit (off)': 8,
};

export const DITHER_MODES = {
  Off: 0,
  'Bayer 2x2': 1,
  'Bayer 4x4': 2,
  'Bayer 8x8': 3,
  'Noise (IGN)': 4,
} as const;

export type DitherMode = (typeof DITHER_MODES)[keyof typeof DITHER_MODES];

/**
 * How the low-res frame reaches the canvas:
 * - 'fit': largest 4:3 rectangle, letterboxed (how a PS1 displayed)
 * - 'integer': exact pixel multiples, letterboxed
 * - 'stretch': fill the canvas
 */
export type ScaleMode = 'fit' | 'integer' | 'stretch';
export const SCALE_MODES: ScaleMode[] = ['fit', 'integer', 'stretch'];
