import { fmt, smoothstep } from '../utils/transitions';
import { Notes, Switch, type SceneProps } from './common';
import './methods.css';

const pairs = [1, 2, 3, 4, -15].map((change, i, values) => ({
  change,
  rank: 1 + values.filter((v) => Math.abs(v) < Math.abs(change)).length,
}));
const positive = pairs.filter(({ change }) => change > 0);
const negative = pairs.filter(({ change }) => change < 0);
const sumRanks = (rows: typeof pairs) => rows.reduce((n, pair) => n + pair.rank, 0);
const mean = pairs.reduce((sum, pair) => sum + pair.change, 0) / pairs.length;
const signed = (value: number) => (value < 0 ? '−' : '+') + fmt(Math.abs(value));

const methods = [
  {
    metric: 'Изменение доли, п. п.',
    unit: 'Сдвиг',
    title: 'Средний сдвиг',
    result: signed(mean) + ' п. п.',
    explanation:
      'Парный t-критерий проверяет среднюю разницу. Падение на 15 п. п. перевешивает четыре прибавки, которые вместе дают 10 п. п.',
    detail:
      'Вычитаем долю в начальном ходе из доли в последнем. Сумма разностей равна −5 п. п. Делим её на пять диалогов. Для самого t-критерия ещё нужна стандартная ошибка среднего.',
  },
  {
    metric: 'Ранг по величине сдвига',
    unit: 'Ранг',
    title: 'Суммы рангов',
    result: sumRanks(positive) + ' против ' + sumRanks(negative),
    explanation:
      'Критерий Уилкоксона учитывает размер изменения через ранг. Наименьшему сдвигу по модулю даём 1, наибольшему 5. Складываем ранги отдельно для роста и спада.',
    detail:
      'Упорядочиваем ненулевые абсолютные разности. При равенстве используем средний ранг. На стороне роста получаем 1 + 2 + 3 + 4 = 10. На стороне снижения один ранг 5.',
  },
  {
    metric: 'По одному голосу на пару',
    unit: 'Голос',
    title: 'Рост и спад',
    result: positive.length + ' против ' + negative.length,
    explanation:
      'Выбираем критерий знаков. Он показывает, какое направление встречается чаще. Каждый диалог с изменением даёт один голос независимо от размера сдвига.',
    detail:
      'Убираем нулевые разности. Если рост и спад равновероятны, число голосов за рост описывает биномиальное распределение с вероятностью ½. На поисковой половине используем точную двустороннюю проверку.',
  },
];

export function Methods({ p, seek }: SceneProps) {
  const rank = smoothstep(0.255, 0.375, p);
  const sign = smoothstep(0.575, 0.695, p);
  const phase = p < 0.315 ? 0 : p < 0.635 ? 1 : 2;
  const method = methods[phase];
  const steady = 1 - Math.max(Math.sin(Math.PI * rank), Math.sin(Math.PI * sign));
  const max = [15, 5, 1][phase];
  return (
    <>
      <section className="graphic centered method-story">
        <Switch
          values={['Парный t-критерий', 'Уилкоксон', 'Критерий знаков']}
          selected={phase}
          change={(i) => seek([0.22, 0.52, 1][i])}
        />
        <div className="method-plot" aria-label={method.metric}>
          <div className="method-row method-axis">
            <span>Сдвиг, п. п.</span>
            <div>
              <span>Снижение</span>
              <b>{method.metric}</b>
              <span>Рост</span>
            </div>
            <span>{method.unit}</span>
          </div>
          {pairs.map(({ change, rank: weight }, i) => {
            const up = change > 0;
            const width =
              ((Math.abs(change) / 15) * (1 - rank) + (weight / 5) * (rank - sign) + sign) *
              smoothstep(i * 0.015, 0.085 + i * 0.015, p);
            return (
              <div key={change} className={'method-row ' + (up ? 'method-up' : 'method-down')}>
                <span aria-label={'Пара ' + (i + 1) + ', ' + signed(change) + ' п. п.'}>
                  {signed(change)}
                </span>
                <div className="method-track">
                  <div className="method-bar" style={{ width: width * 50 + '%' }}>
                    {Array.from({ length: weight - 1 }, (_, j) => (
                      <i key={j} style={{ left: (100 * (j + 1)) / weight + '%', opacity: rank - sign }} />
                    ))}
                  </div>
                </div>
                <b style={{ opacity: steady }}>
                  {phase === 0 ? signed(change) : phase === 1 ? weight : up ? '+1' : '−1'}
                </b>
              </div>
            );
          })}
          <div className="method-row method-scale" style={{ opacity: steady }} aria-hidden="true">
            <div>
              <span>{phase === 1 ? max : '−' + max}</span>
              <span>0</span>
              <span>{phase === 1 ? max : '+' + max}</span>
            </div>
          </div>
        </div>
        <div className="method-result" style={{ opacity: steady }}>
          <span>{method.title}</span>
          <b>{method.result}</b>
        </div>
        <p className="caption">{method.explanation}</p>
      </section>
      <Notes
        title={method.metric}
        source="H2 · Выбор метода · Учебный пример"
        tip="Пять учебных пар иллюстрируют, что именно учитывает каждый метод. Выводы о сдвиге в корпусе делаем на поисковой выборке с поправкой на множественные проверки."
      >
        <strong>{method.result}</strong>
        <p>{method.title}</p>
        <p>{method.detail}</p>
        <p>
          Цвет показывает направление, длина полосы показывает вклад пары. При смене метода меняется шкала.
          Слева остаётся исходная разница долей наречий в процентных пунктах.
        </p>
      </Notes>
    </>
  );
}
