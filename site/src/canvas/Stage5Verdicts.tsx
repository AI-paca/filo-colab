import { ArrowUpRight, CheckCircle2, SlidersHorizontal, XCircle } from 'lucide-react';
import { H1_DATA, H4_DATA } from '../data/researchData';
import { thresholds } from '../data/results.json';
import { coverage, samples, significantStyles } from '../utils/styleMap';
import { colab, repo } from '../data/story';
import { computeReproMetrics, fmt, smoothstep } from '../utils/transitions';
import { Bars, Notes, orange, type SceneProps } from './common';
import './verdicts.css';

const decimal = (number: number) => String(number).replace('.', ',');
const { start1, start2, dialogs } = H4_DATA.tone;
const outside = coverage(1)[5];

export function Stage5Verdicts({ p, params, openParams }: SceneProps & { openParams?: () => void }) {
  const live = computeReproMetrics(params);
  const [firstStyles, secondStyles] = significantStyles(params.fdrQ);
  const { t, l1, l2, a1, a2 } = live.h2WordPoint;
  const same = thresholds.map((row) => row.same.filter((q) => q < params.fdrQ).length);
  const tostPassed = Number(live.h4TostPassStart1) + Number(live.h4TostPassStart2);
  const lengthCheck =
    t === 161
      ? 'При q < 0,05 оба списка совпадают с полными с 161 до 674 слов.'
      : `При T = ${t} и q < 0,05 в двух списках пропало ${l1 + l2}, добавилось ${a1 + a2}.`;
  const toneCheck = ['ни один интервал не попал', 'один из двух интервалов попал', 'оба интервала попали'][
    tostPassed
  ];
  const projected = [
    {
      code: 'H1',
      passed: live.h1RiskPassedCount === live.h1RiskTotalCount && live.h1ReductionPass,
      title: 'Профиль L(t) может заменить разметку',
      headline: `${live.h1RiskPassedCount} / ${live.h1RiskTotalCount} проверок риска при допуске ${params.errorLimitPct} %`,
      detail: `На восьми признаках потеря ${fmt(live.h1LossPp, 2)} п. п. при допуске ${decimal(params.tolerancePp)} п. п. Для дальнейшего анализа взяли разметку агента. Его F1 для речи пользователя — ${fmt(H1_DATA.direct.agent.f1, 2)} %.`,
    },
    {
      code: 'H2',
      passed: live.h2Start1Count > 0 && live.h2Start2Count > 0,
      title: 'Частоты меняются к концу диалога',
      headline: `${live.h2Start1Count} / 148 с 1-го · ${live.h2Start2Count} / 148 со 2-го`,
      detail: `Число сдвигов на одних и тех же 12 633 диалогах — ${same[0]} с первого хода и ${same[1]} со второго. ${lengthCheck}`,
    },
    {
      code: 'H3',
      passed: live.h3ConfirmedCount > 0,
      title: 'Направление изменений устойчиво',
      headline: `${live.h3ConfirmedCount} из 22 прошли все проверки · ↑${live.h3RisingCount} / ↓${live.h3FallingCount}`,
      detail:
        params.fdrQ === 0.05 && t === 161
          ? 'На 8 104 новых диалогах наречия и частицы встречаются чаще. Императивы, глаголы второго лица, существительные и точки — реже.'
          : 'На 8 104 новых диалогах сверили направление сдвига и тренда с обоих начал. Порог q применён к 22 признакам статьи при T = 161.',
    },
    {
      code: 'H4',
      passed: false,
      title: 'После просьбы команда звучит чаще случайного',
      headline: `${start1.reqToCmd} из ${start1.reqTotal} при ожидании ${fmt(start1.expCmd, 2)} · q = 1`,
      detail: `Со второго хода — ${start2.reqToCmd} из ${start2.reqTotal} при ожидании ${fmt(start2.expCmd, 2)}. Устойчивой смены профилей не нашли. Просьб всего 6,23 % по оценке GPT-6. В границы TOST ±${decimal(params.tostMarginPp)} п. п. ${toneCheck}.`,
    },
    {
      code: 'H5',
      passed: false,
      title: 'У промтов есть особый стиль',
      headline: `${fmt(outside)} из ${fmt(samples[0].dots.length)} вне пяти стилей при равной длине`,
      detail: `С первого хода частота сближения значимо отличается от фона для ${firstStyles} из 5 стилей. ${secondStyles ? `Со второго — для ${secondStyles} из 5.` : 'Со второго хода значимых различий нет.'} Устойчивого сближения с одним стилем не нашли.`,
    },
  ];

  // Keep the final grid in place, including when the parameters are edited.
  const entrance = (i: number) => {
    const reveal = smoothstep(i * 0.016, i * 0.016 + 0.06, p);
    return { opacity: 0.52 + 0.48 * reveal, transform: 'translateY(' + (1 - reveal) * 10 + 'px)' };
  };

  return (
    <>
      <section data-testid="stage5-verdicts-layer" className="graphic verdicts">
        <div data-testid="shot-19-card" className="w-full max-w-[1100px]">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="verdicts-heading">Выводы в пределах исследованного корпуса · H1–H5</h1>
              <div className="text-xs text-[#526577] mt-0.5 tabular-nums">
                Текущие константы · q = {decimal(params.fdrQ)}, T = {t}, допуск риска ={' '}
                {decimal(params.errorLimitPct)} %, TOST = ±{decimal(params.tostMarginPp)} п. п.
              </div>
            </div>
            <button
              type="button"
              onClick={openParams}
              className="verdicts-settings inline-flex items-center gap-2 rounded-xl bg-[#14202B] text-white px-3.5 py-2 text-xs font-semibold shadow-sm"
            >
              <SlidersHorizontal aria-hidden="true" />
              <span>Изменить константы (живой пересчёт)</span>
            </button>
          </div>
          <div className="verdicts-grid">
            {projected.map(({ code, title, passed, headline, detail }, i) => (
              <article
                key={code}
                style={entrance(i)}
                className="rounded-2xl bg-white border border-[#D7E1EC] p-4 shadow-[0_6px_22px_rgba(20,32,43,0.06)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#1A73E8] bg-[#EFF6FF] px-2 py-0.5 rounded">
                    {code}
                  </span>
                  <span
                    className={
                      'inline-flex items-center gap-1 text-[11px] font-bold ' +
                      (passed ? 'text-[#0F766E]' : 'text-[#B44622]')
                    }
                  >
                    {passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{passed ? 'Подтверждена' : 'Не подтверждена'}</span>
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-bold text-[#14202B] leading-snug">{title}</h3>
                <div className="mt-1 font-mono text-xs font-semibold text-[#0F766E] tabular-nums">
                  {headline}
                </div>
                <p className="mt-2 text-xs text-[#526577] leading-relaxed">{detail}</p>
              </article>
            ))}
            <article
              style={entrance(5)}
              className="rounded-2xl bg-[#14202B] text-white p-4 shadow-[0_8px_28px_rgba(20,32,43,0.16)] flex flex-col justify-between"
            >
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#93C1FD]">
                  Следующий шаг исследования
                </div>
                <h3 className="verdicts-next mt-2 text-lg font-medium leading-snug">
                  Независимая ручная разметка просьб и команд
                </h3>
                <p className="mt-2 text-xs text-[#CBD5E1] leading-relaxed">
                  Оснований говорить о снижении вежливости нет. Тон оценивал агент. Нужны независимые оценки
                  людей, которые не видели меток агента.
                </p>
              </div>
              <div className="mt-3 pt-3 border-t border-white/15 text-[11px] font-mono text-[#94A3B8] tabular-nums">
                Корпус · 5 549 248 → 473 520 → 83 689 → 8 104
              </div>
            </article>
          </div>
        </div>
      </section>
      <Notes
        title="Как проверяли изменение тона"
        tip={
          <>
            <h3>Что меняют константы</h3>
            <p>
              Меняются пороги для уже вычисленных значений. Для другого состава выборки или переобучения
              моделей нужен новый расчёт. В статье ±15 п. п. для TOST выбрали после просмотра данных.
            </p>
            <h3>Воспроизвести расчёт</h3>
            <a href={colab} target="_blank" rel="noreferrer">
              Блокнот в Colab <ArrowUpRight />
            </a>
            <a href={repo} target="_blank" rel="noreferrer">
              Код исследования <ArrowUpRight />
            </a>
          </>
        }
      >
        <strong>{dialogs} диалога</strong>
        <p>Агент присвоил просьбе 0, другому речевому акту 1, команде 2. Сравнили первый и последний ход.</p>
        <Bars
          rows={[
            ['Балл вырос', start1.up, orange],
            ['Не изменился', start1.zero],
            ['Снизился', start1.down],
          ]}
          max={dialogs}
        />
        <p>Критерий знаков дал p = {fmt(start1.p, 3)}. Переход к более высокому баллу не преобладал.</p>
      </Notes>
    </>
  );
}
