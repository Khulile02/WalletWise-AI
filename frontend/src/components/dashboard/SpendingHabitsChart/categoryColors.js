const PALETTE = [
  "#16bad3",
  "#00d77e",
  "#ff6060",
  "#f7b955",
  "#a78bfa",
  "#f472b6",
  "#34d399",
  "#fb923c",
];

// SHARED CATEGORY COLOURS

export function getCategoryColor(categoryName) {
  const name = String(categoryName ?? "")
    .trim()
    .toLowerCase();

  if (/grocer|supermarket|food/.test(name)) {
    return PALETTE[0];
  }

  if (/fuel|petrol|diesel/.test(name)) {
    return PALETTE[1];
  }

  if (/utilit|electricity|water/.test(name)) {
    return PALETTE[2];
  }

  if (/rent|housing|mortgage/.test(name)) {
    return PALETTE[3];
  }

  if (/transport|travel|commut/.test(name)) {
    return PALETTE[4];
  }

  if (/entertainment|leisure|dining/.test(name)) {
    return PALETTE[5];
  }

  // Keep unknown categories consistent as well.
  let hash = 0;

  for (const character of name) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }

  return PALETTE[hash % PALETTE.length];
}
