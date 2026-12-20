// Only use explicit measurements in catalog copy. Never infer a spec from a model name.
export function productSpecs(description: string, sku: string) {
  const bluetooth = description.match(/\bBluetooth\s+(\d+(?:\.\d+)?)\b/i)?.[1];
  const range = description.match(/\b(\d[\d,]*\s*m)\s+range\b/i)?.[1];
  const riders = description.match(/\bup to (\d+) riders\b/i)?.[1];
  const width = description.match(/\bup to (\d+\s*mm) wide\b/i)?.[1];
  const specs = [];
  if (bluetooth) specs.push({ label: 'bluetooth', value: bluetooth, icon: 'headset' as const });
  if (range) specs.push({ label: 'range', value: range, icon: 'path' as const });
  if (riders) specs.push({ label: 'riders', value: riders, icon: 'motorcycle' as const });
  if (width) specs.push({ label: 'width', value: width, icon: 'phone' as const });
  if (/clip or the adhesive mount/i.test(description)) specs.push({ label: 'mounts', value: '2', icon: 'wrench' as const });
  if (specs.length < 3) specs.push({ label: 'sku', value: sku, icon: 'box' as const });
  return specs.slice(0, 3);
}
