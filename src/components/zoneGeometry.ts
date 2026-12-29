// Minimum screen height makes narrow price ranges visible. The quoted bounds
// remain the actual prices, and the center stays at the true price midpoint.
export function zonePixels(top: number, bottom: number, y: (price: number) => number, minHeight = 12) {
  const a = y(top), b = y(bottom);
  const height = Math.max(minHeight, Math.abs(b - a));
  return { y: (a + b - height) / 2, height };
}
