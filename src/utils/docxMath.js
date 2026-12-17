// MathML (from editor/math.js) as a Word equation (PEER-49). Word's own equation objects cover
// fractions, powers, roots, sums and accents; anything else (a matrix, for example) gives null,
// and the caller writes the LaTeX text instead of something wrong.
const ACCENTS = { '‾': '̅', '¯': '̅', '^': '̂', ˆ: '̂', '~': '̃', '˜': '̃', '˙': '̇', '→': '⃗' };
const FLAT = new Set(['math', 'mrow', 'mstyle', 'mpadded', 'semantics']);
const TEXT = new Set(['mi', 'mn', 'mo', 'mtext']);

class Unsupported extends Error {}

function partsOf(nodes, docx) {
  return nodes.flatMap((n) => convert(n, docx));
}

function convert(node, docx) {
  const name = node.localName.toLowerCase();
  const kids = [...node.children];
  const one = (i) => {
    const parts = kids[i] ? convert(kids[i], docx) : [];
    return parts.length ? parts : [new docx.MathRun('')];
  };
  if (FLAT.has(name)) return partsOf(kids, docx);
  if (TEXT.has(name)) return node.textContent ? [new docx.MathRun(node.textContent)] : [];
  switch (name) {
    case 'mspace':
      return [];
    case 'mfrac':
      return [new docx.MathFraction({ numerator: one(0), denominator: one(1) })];
    case 'msup':
      return [new docx.MathSuperScript({ children: one(0), superScript: one(1) })];
    case 'msub':
      return [new docx.MathSubScript({ children: one(0), subScript: one(1) })];
    case 'msubsup':
    case 'munderover':
      return [new docx.MathSubSuperScript({ children: one(0), subScript: one(1), superScript: one(2) })];
    case 'msqrt':
      return [new docx.MathRadical({ children: partsOf(kids, docx) })];
    case 'mroot':
      return [new docx.MathRadical({ children: one(0), degree: one(1) })];
    case 'munder':
      return [new docx.MathLimitLower({ children: one(0), limit: one(1) })];
    case 'mover': {
      const accent = ACCENTS[kids[1]?.textContent];
      if (accent && kids[0]?.textContent.length === 1) return [new docx.MathRun(kids[0].textContent + accent)];
      return [new docx.MathLimitUpper({ children: one(0), limit: one(1) })];
    }
    default:
      throw new Unsupported(name);
  }
}

/** A docx Math object, or null when the equation uses something Word's objects here don't cover. */
export function wordMath(math, docx) {
  if (!math) return null;
  try {
    const children = convert(math, docx);
    return children.length ? new docx.Math({ children }) : null;
  } catch (err) {
    if (err instanceof Unsupported) return null;
    throw err;
  }
}
