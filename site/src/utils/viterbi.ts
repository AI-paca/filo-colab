export const tags = ['O', 'B', 'I'] as const;
export type Trace = { tokens: { scores: number[] }[]; trans: number[][] };

// Same recurrence as src/filo/cleaning/bio/model.py::decode. Emissions and
// transitions already contain the checkpoint's bias and O → I constraint.
export function decode({ tokens, trans }: Trace) {
  const argmax = (values: number[]) => values.indexOf(Math.max(...values));
  const links: number[][] = [];
  let score = tokens[0].scores;
  const totals = [score];
  for (const { scores } of tokens.slice(1)) {
    const back: number[] = [];
    score = scores.map((emission, to) => {
      const options = score.map((s, from) => s + trans[from][to]);
      const from = argmax(options);
      back.push(from);
      return options[from] + emission;
    });
    links.push(back);
    totals.push(score);
  }
  const path = [argmax(score)];
  for (let i = links.length - 1; i >= 0; i--) path.unshift(links[i][path[0]]);
  return { path, links, totals };
}
