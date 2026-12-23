import { normalized, type Content } from "@kai/contracts";
function similar(x: string, y: string) {
  const a = normalized(x),
    b = normalized(y);
  if (!a || !b) return false;
  if (a === b) return true;
  const tokens = (s: string) =>
    new Set(
      s
        .split(" ")
        .filter(
          (t) =>
            ![
              "a",
              "an",
              "the",
              "of",
              "is",
              "do",
              "does",
              "are",
              "to",
              "in",
              "what",
              "how",
            ].includes(t),
        ),
    );
  const l = tokens(a),
    r = tokens(b);
  if (Math.min(l.size, r.size) < 4) return false;
  const shared = [...l].filter((t) => r.has(t)).length;
  return (2 * shared) / (l.size + r.size) >= 0.84;
}
export function repeated(kind: string, a: Content, b: Content) {
  if (similar(a.title, b.title)) return true;
  if (kind === "facts") return similar(a.body, b.body);
  if (!a.refs.some((id) => b.refs.includes(id))) return false;
  if (kind === "cards")
    return normalized(a.body).split(" ").length >= 5 && similar(a.body, b.body);
  return (
    normalized(a.explanation).split(" ").length >= 5 &&
    similar(a.explanation, b.explanation)
  );
}
