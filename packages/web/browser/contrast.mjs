export function contrastAgainstSurface(element, property) {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const paint = (color) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  };
  const luminance = () => {
    const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), (byte) => {
      const channel = byte / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const backgrounds = [];
  let layer = property === "backgroundColor" ? element.parentElement : element;
  while (layer) {
    backgrounds.unshift(getComputedStyle(layer).backgroundColor);
    layer = layer.parentElement;
  }
  paint("white");
  backgrounds.forEach(paint);
  const surface = luminance();
  paint(getComputedStyle(element)[property]);
  const foreground = luminance();
  return (Math.max(surface, foreground) + 0.05) / (Math.min(surface, foreground) + 0.05);
}
