import { RotateCcw } from 'lucide-react';
import { computeReproMetrics, DEFAULT_REPRO_PARAMS, fmt, type ReproParams } from '../utils/transitions';
import data from '../data/results.json';
import { colab, repo } from '../data/story';

interface ParamsDrawerProps {
  params: ReproParams;
  onChange: (next: ReproParams) => void;
}
export function ParamsDrawer({ params, onChange }: ParamsDrawerProps) {
  const { M, N, window, permutations } = params;
  const m = computeReproMetrics(params);
  const rows: [keyof ReproParams, string, number, number, number, string][] = [
    [
      'M',
      'M · Примеры на причину очистки',
      1,
      150,
      1,
      'Берём до M примеров из каждой группы. В 30 группах очистки получится ' +
        fmt(data.sizes.reduce((a, n) => a + Math.min(M, n), 0)) +
        ' примеров. Объём корпуса не меняется. При смене M или SEED используйте пустой каталог DATA.',
    ],
    [
      'N',
      'N · Ручная панель',
      2,
      300,
      2,
      'По ' +
        N / 2 +
        ' сообщений с контекстом и без него по меткам агента. Готовая панель рассчитана на 300. Для другого набора понадобятся соответствующие ответы человека.',
    ],
    [
      'window',
      'T_STEP · Единиц в окне L(t)',
      1,
      24,
      1,
      'Слово, число или знак занимают одну позицию. В примере с переводом окон будет ' +
        Math.ceil(8 / window) +
        '. ' +
        (3 % window === 0
          ? 'Граница после слова «русский» совпадёт с краем окна.'
          : 'Граница после слова «русский» окажется внутри окна.') +
        ' Проверьте на карте признаков.',
    ],
    [
      'tolerancePp',
      'TOLERANCE · Потеря, п. п.',
      0,
      10,
      0.1,
      'При CORE_SIZE = 8 потеря относительно лучшего результата при 64 признаках составляет 6,50 п. п. ' +
        (m.h1ReductionPass ? 'Укладывается в допуск.' : 'Превышает допуск.'),
    ],
    [
      'errorLimitPct',
      'ERROR_LIMIT · Риск ошибки, %',
      1,
      100,
      1,
      'Верхняя доверительная граница ниже порога в ' +
        m.h1RiskPassedCount +
        ' из 12 сравнений. Три варианта модели и четыре вида ошибки. В блокноте задайте долю, например 0.05 для 5 %.',
    ],
    [
      'fdrQ',
      'FDR · Порог для q',
      0.001,
      0.12,
      0.001,
      'Полные ходы. С первого сдвигов ' +
        m.h2Start1Count +
        ', со второго ' +
        m.h2Start2Count +
        '. Из 22 кандидатов статьи все проверки проходят ' +
        m.h3ConfirmedCount +
        '. На сайте меняется порог для сохранённых q.',
    ],
    [
      'wordLimitT',
      'T · Авторских слов на ход',
      3,
      674,
      1,
      'С первого хода найдено ' +
        m.h2WordPoint.c1 +
        ', со второго ' +
        m.h2WordPoint.c2 +
        ' сдвигов при q < 0,05. В блокноте T подбирает choose_t. Чтобы задать вручную, измените T после вызова функции до проверки на отложенных данных.',
    ],
    [
      'permutations',
      'PERMUTATIONS · Перестановки',
      99,
      49999,
      100,
      'Первый ход фиксируем. Минимальное p = 1 / (B + 1) ≈ ' +
        fmt(1 / (permutations + 1), 6) +
        '. Чтобы получить новые p, повторите расчёт.',
    ],
    [
      'tostMarginPp',
      'MARGIN_PP · Граница TOST, ± п. п.',
      1,
      25,
      1,
      '90%-й интервал с первого хода от −10,45 до +6,20 ' +
        (m.h4TostPassStart1 ? 'внутри' : 'вне') +
        ' границ. Со второго от −12,41 до +6,03 — ' +
        (m.h4TostPassStart2 ? 'внутри.' : 'вне.') +
        ' В статье ±15 п. п. выбраны после просмотра данных.',
    ],
  ];
  return (
    <section className="settings research-params" aria-label="Параметры исследования">
      <p>
        Здесь можно менять условия примера и пороги в готовых таблицах. Текст статьи и исходные результаты
        остаются прежними.
      </p>
      <details>
        <summary>Где менять параметры в расчёте</summary>
        <p>
          Откройте{' '}
          <a href={colab} target="_blank" rel="noreferrer">
            копию блокнота в Colab
          </a>
          . В поиске найдите имя параметра. M, N, T_STEP и SEED = 1049 находятся в начале. Остальные задаются
          перед соответствующей проверкой. FDR и ALPHA импортируются из{' '}
          <a target="_blank" rel="noreferrer" href={repo + '/blob/main/src/filo/verdicts.py'}>
            verdicts.py
          </a>
          . Переопределите их после импорта.
        </p>
        <p>
          MIN_WORDS = 3 отсекает короткие ходы. RHO_MIN = 0,30 объединяет близкие признаки. K = 100 задаёт
          панель диалогов для оценки тона. Размер панели должен соответствовать разметке. Для полного
          пересчёта запустите все ячейки в новой среде.
        </p>
      </details>
      {rows.map(([key, title, min, max, step, hint]) => (
        <label key={key}>
          <div>
            {title}
            <b>{String(params[key]).replace('.', ',')}</b>
          </div>
          <input
            type="range"
            value={params[key]}
            min={min}
            max={max}
            step={step}
            onChange={(e) => onChange({ ...params, [key]: Number(e.target.value) })}
          />
          <p>{hint}</p>
        </label>
      ))}
      <div className="settings-footer">
        <button onClick={() => onChange(DEFAULT_REPRO_PARAMS)}>
          <RotateCcw />
          Как в статье
        </button>
      </div>
    </section>
  );
}
