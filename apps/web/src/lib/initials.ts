/**
 * A name's initials for its circle or square: two Latin letters ("Karim Adel"
 * is KA), or one Arabic letter, since two joined ones read as a word. "?" for
 * no name.
 */
export function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (/[\u0600-\u06FF]/.test(trimmed)) {
    const words = trimmed.split(/\s+/).filter((w) => w.length > 1);
    return (words[0] ?? trimmed)[0] ?? '?';
  }
  const words = trimmed.replace(/[—\-–&.]/g, ' ').split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const second = words[1]?.[0] ?? '';
  return (first + second).toUpperCase() || trimmed[0].toUpperCase();
}
