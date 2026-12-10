const rules = [
  ['Food', /\b(restaurant|swiggy|zomato|grocer(y|ies))\b/i],
  ['Travel', /\b(uber|ola|bus|metro)\b/i],
  ['Education', /\b(textbooks?|college fees?|stationery)\b/i],
  ['Shopping', /\b(amazon|clothing|shoes)\b/i],
  ['Entertainment', /\b(cinema|movies?|gaming)\b/i],
];

export function suggestCategory(description) {
  const matches = rules.filter(([, pattern]) => pattern.test(description));
  return matches.length === 1 ? matches[0][0] : null;
}
