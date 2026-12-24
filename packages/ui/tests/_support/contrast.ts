/** Red, green and blue, each up to 255 */
export type Rgb = [number, number, number];

/** The contrast WCAG 2 asks for between a text and its ground */
export const AA = 4.5;

const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([red, green, blue]: Rgb) => 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);

/** WCAG 2's contrast ratio of two colours */
export function contrast(one: Rgb, other: Rgb): number {
  const [light, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (darker + 0.05);
}

/** `color` at an opacity over an opaque ground, as a browser paints it */
export const over = (color: Rgb, opacity: number, ground: Rgb): Rgb =>
  color.map((value, index) => value * opacity + ground[index] * (1 - opacity)) as Rgb;
