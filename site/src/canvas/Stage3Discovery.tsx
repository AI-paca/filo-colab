import { steps } from '../data/story';
import './discovery.css';
import { useState } from 'react';
import data from '../data/results.json';
import { clamp, fmt, smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, teal, orange, gray, type SceneProps } from './common';
import { Pairs } from './Pairs';
import { Methods } from './Methods';
import { LengthScan } from './LengthScan';
import { FeatureFlow } from './FeatureFlow';
import { Trend } from './Trend';

const starts = ['С первого хода', 'Со второго хода'];

// Each ribbon starts with the measured share of pairs. The middle ribbon
// peels off because a zero difference has no sign in the binomial test.
function Signs({ p, seek }: SceneProps) {
  const [chosen, setStart] = useState<number | null>(null);
  const start = chosen ?? Number(p >= 0.5);
  const phase = chosen === null ? (p < 0.5 ? 2 * p : 2 * p - 1) : 1;
  const row = data.votes[start];
  const votes = row.up + row.down;
  const separate = smoothstep(0.02, 0.4, phase);
  const discard = smoothstep(0.4, 0.62, phase);
  const bands = [
    { name: 'Чаще', n: row.up, color: teal },
    { name: 'Поровну', n: row.ties, color: '#8597a6' },
    { name: 'Реже', n: row.down, color: orange },
  ];
  return (
    <>
      <section className="graphic centered discovery">
        <Switch
          values={starts}
          selected={start}
          change={(i) => {
            setStart(i);
            seek(1);
          }}
        />
        <div className="sign-flow">
          <div className="source-pairs">
            <b>{fmt(row.n)}</b>пар ходов
          </div>
          <svg viewBox="0 0 500 270" preserveAspectRatio="none" aria-hidden="true">
            {bands.map(({ color, n }, i) => {
              const thickness = (144 * n) / row.n;
              const y0 = 63 + (144 * bands.slice(0, i).reduce((a, r) => a + r.n, 0)) / row.n + thickness / 2;
              const y = y0 + (45 + i * 90 - y0) * separate;
              const path = 'M0 ' + y0 + ' C205 ' + y0 + ' 295 ' + y + ' 500 ' + y;
              return (
                <g key={i} opacity={i === 1 ? 1 - 0.78 * discard : 1}>
                  <defs>
                    <linearGradient id={'flow-' + i} x1="0" x2="500" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#347ee2" stopOpacity=".75" />
                      <stop offset="1" stopColor={color} />
                    </linearGradient>
                  </defs>
                  <path
                    d={path}
                    stroke={'url(#flow-' + i + ')'}
                    fill="none"
                    strokeWidth={thickness - 1}
                    pathLength="1"
                    strokeDasharray="1 1"
                    strokeDashoffset={1 - smoothstep(0, 0.48, phase * 0.89 + 0.09)}
                  />
                  {[-0.27, 0, 0.27].map((offset, j) => (
                    <path
                      key={j}
                      d={path}
                      transform={'translate(0 ' + thickness * offset + ')'}
                      stroke="white"
                      strokeOpacity={0.68}
                      strokeWidth={3.5}
                      fill="none"
                      strokeLinecap="round"
                      strokeDasharray="1 31"
                      strokeDashoffset={-p * 710 + j * 19}
                    />
                  ))}
                </g>
              );
            })}
          </svg>
          <div className="sign-results">
            {bands.map(({ name, n, color }, i) => (
              <div key={name} style={{ opacity: 0.4 + 0.6 * separate }}>
                <b style={{ color, textDecoration: i === 1 && discard > 0.6 ? 'line-through' : 'none' }}>
                  {fmt(n)}
                </b>
                {name}
              </div>
            ))}
          </div>
        </div>
        <div className="sign-total">
          <div>
            <b>{fmt(votes)}</b> пар с изменением
          </div>
          <div className="sign-weight">
            <div style={{ width: (100 * row.up) / votes + '%' }} />
          </div>
          <div>
            <b>{fmt((100 * row.up) / votes, 1)} %</b> за рост
          </div>
        </div>
        <p className="caption">
          <b>Критерий знаков</b> проверяет, одинаково ли часто встречаются рост и спад. При q &lt; 0,05
          значимы сдвиги 127 из 148 признаков с первого хода и 23 со второго. В обоих списках есть 22 общих
          признака.
        </p>
      </section>
      <Notes
        title="Наречия · поиск"
        tip="Сравниваем знаки разности внутри каждой пары. Если оба знака равновероятны, число голосов за рост подчиняется биномиальному распределению. На поиске учитываем оба направления. Для 148 признаков корректируем p методом Бенджамини — Хохберга."
        source="Таблицы 6 и 7 · Приложение 1"
      >
        <strong>{fmt(row.n)}</strong>
        <p>пар на поисковой половине корпуса</p>
        <Bars
          rows={[
            ['Рост', row.up],
            ['Снижение', row.down, orange],
            ['Без изменения', row.ties, gray],
          ]}
        />
        <p>
          По полным репликам получаем 127 значимых сдвигов с первого хода и 23 со второго. В пересечении
          остаётся 22 признака.
        </p>
      </Notes>
    </>
  );
}

export function Stage3Discovery(props: SceneProps) {
  const { id, p } = props;
  if (id === 'length') return <LengthScan {...props} />;
  if (id === 'trend' || id === 'rank-method') {
    const demo = id === 'rank-method';
    const [start, end] = demo ? [0, 0.44] : [0.47, 1];
    return (
      <Trend
        {...props}
        p={start + p * (end - start)}
        seek={(v, run) => {
          if (v < 0.46 !== demo)
            props.jump(steps.findIndex((step) => step.id === (v < 0.46 ? 'rank-method' : 'trend')));
          const [a, b] = v < 0.46 ? [0, 0.44] : [0.47, 1];
          props.seek((v - a) / (b - a), run);
        }}
      />
    );
  }
  if (id === 'checks') return <FeatureFlow {...props} />;
  if (id === 'question')
    return (
      <>
        <div className="graphic centered">
          <div className="chat actual-dialog">
            {[
              'Привет, можешь пожалуйста рассказать про проблемы внутренней миграции в современной России: нужно ли вмешиваться государству?',
              'а ещё',
              'расскажи мне о каждом пункте более детально',
            ].map((line, i) => {
              const a = smoothstep(i * 0.26, i * 0.26 + 0.18, p);
              return (
                <div key={line} style={{ opacity: a, transform: 'translateY(' + 24 * (1 - a) + 'px)' }}>
                  <small>
                    Ход {i + 1} · {['Просьба', 'Уточнение', 'Повелительное наклонение'][i]}
                  </small>
                  {i === 0 ? (
                    <>
                      {line.slice(0, 8)}
                      <mark>{line.slice(8, 25)}</mark>
                      {line.slice(25)}
                    </>
                  ) : i === 2 ? (
                    <>
                      <mark>{line.slice(0, 8)}</mark>
                      {line.slice(8)}
                    </>
                  ) : (
                    line
                  )}
                </div>
              );
            })}
          </div>
          <div className="caption">
            «Можешь пожалуйста» сменилось на «расскажи». Стал ли пользователь менее вежливым или ему уже не
            нужно повторять просьбу целиком?
          </div>
        </div>
        <Notes
          title="Как устроена проверка"
          source="WildChat · Ходы 1–3 · H2 и H3"
          tip="Делим диалоги пополам. В одной половине ищем изменения. В другой проверяем их направление. Один диалог целиком остаётся на одной стороне."
        >
          <strong>83 689</strong>
          <p>диалогов с двумя и более пригодными ходами после очистки, до разметки агентом</p>
          <p>
            Реплики приведены подряд с исходной орфографией. Это пример из корпуса, а не ручная оценка
            вежливости. «а ещё» содержит два слова. При минимуме в три слова вторая пара в этом диалоге не
            пройдёт отбор.
          </p>
          <div className="halves" style={{ gap: smoothstep(0.25, 0.75, p) * 18 + 'px' }}>
            <b>Поиск</b>
            <b>Проверка</b>
          </div>
        </Notes>
      </>
    );
  if (id === 'pairs') return <Pairs {...props} />;
  if (id === 'sign-method') return <Methods {...props} />;
  return <Signs {...props} />;
}
