// The article groups H2 and H3 in one chapter of the site. Only H2 has a
// numbered figure. H3 reports its validation results in Table 8.
export const figures = [
  {
    number: 1,
    steps: 'heatmap core reduction',
    title: 'Совпадение с разметкой при сокращении набора языковых признаков',
  },
  {
    number: 2,
    steps: 'panel bio bio-model bio-groups benchmark author',
    title: 'Качество выделения речи и время обработки сообщения',
  },
  {
    number: 3,
    steps: 'question pairs sign-method signs length',
    title: 'Устойчивость вывода H2 при изменении числа диалогов',
  },
  { number: 4, steps: 'profiles', title: 'Средняя ρ Спирмена внутри диалогов после очистки' },
  {
    number: 5,
    steps: 'intent transitions score',
    title: 'Что следует за просьбой и за командой по разметке агента',
  },
  { number: 6, steps: 'rarity tone', title: 'Средняя ρ Спирмена внутри диалогов с разметкой речевых актов' },
  { number: 7, steps: 'h5 styles', title: 'Наблюдаемые доли сближения со стилями и случайный фон' },
];

export function figuresForStep(id: string, all = false) {
  if (all || id === 'results') return figures;
  return figures.filter((figure) => figure.steps.split(' ').includes(id));
}
