import { lazy, Suspense, useState, useEffect } from 'react';
import { Bars, Notes, orange, purple, teal, type SceneProps } from './common';
import { CLEAN_GROUPS, LANGUAGE_SPHERES } from '../data/researchData';
import { fmt, smoothstep } from '../utils/transitions';
const Scene = lazy(() => import('../three/Stage1Scene').then((m) => ({ default: m.Stage1Scene })));
const details = [
  [
    'Источники',
    'В WildChat учитываем один ход человека. В Arena считаем пару ответов одним наблюдением. Щёлкните по шару языка, чтобы убрать его.',
    'Таблица 1 · До отбора',
  ],
  [
    'По языковой метке',
    'Русская метка есть у 13,2 % сообщений. После удаления 29 438 повторов и конфликтов для очистки останется 702 968.',
    'Таблица 1 · Язык',
  ],
  [
    'Решения об очистке',
    'Из 29 711 сообщений с общей формулировкой у 14 241 есть ещё как минимум два похожих текста. Остальные 15 470 тоже откладываем. Совпадение фразы само по себе не доказывает, что сообщение надо удалить.',
    'Очистка · До допуска',
  ],
  [
    'Проверка примеров',
    'M ограничивает число примеров по каждой причине. Вся группа остаётся в расчёте. Из 22 записей при M = 150 можно показать только 22.',
    'Параметры → M',
  ],
  [
    'Что ушло',
    'Повторы отсекаются при загрузке. В число 121 713 удалённых при очистке они не входят.',
    'Таблица 1 · Очистка',
  ],
  [
    'Сохранено 581 255',
    'Без допуска остаются 106 700 спорных сообщений и 1 035 одиночных приветствий. Для сравнения ходов нужны как минимум две пригодные реплики.',
    'Таблица 1 · Допуск',
  ],
];
function FlatScene({ t }: { t: number }) {
  const groups = t < 2.6 ? LANGUAGE_SPHERES : CLEAN_GROUPS;
  if (t < 0.4)
    return (
      <div className="flat">
        <i style={{ width: 'min(40%,280px)', background: 'linear-gradient(130deg,#4285ff,#00b590)' }}>
          5 549 248
        </i>
      </div>
    );
  return (
    <div className="flat">
      {groups.map((g) => {
        const lang = 'pos' in g;
        const [x, y] = lang ? g.pos : t < 3.5 ? g.p4 : t < 4.5 ? g.p5 : t < 5.5 ? g.p6 : g.p7;
        const visible = lang ? t < 1.45 || g.isRu : g.kind !== 'drop' || t < 4.5;
        return (
          <i
            key={g.id}
            style={{
              left: 50 + 8.8 * x + '%',
              top: 50 - y * 13 + '%',
              width: g.r * 16 + '%',
              background: 'radial-gradient(circle at 30% 20%,' + g.tone.light + ',' + g.tone.deep + ')',
              opacity: visible ? 1 : 0,
            }}
          >
            {visible && g.r > 0.6 ? g.label : ''}
          </i>
        );
      })}
    </div>
  );
}
export function Corpus({
  index,
  p,
  params,
  id,
  timelineT: t,
}: SceneProps & { index: number; timelineT: number }) {
  const [feedback, toast] = useState('');
  const [deleted, onRemoved] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => toast(''), [id]);
  useEffect(() => {
    if (!feedback) return;
    const id = setTimeout(() => toast(''), 1400);
    return () => clearTimeout(id);
  }, [feedback]);
  const drops = ['g_tr', 'g_seo', 'g_cat', 'g_log', 'g_exm'].map((id) =>
    CLEAN_GROUPS.find((g) => g.id === id)!,
  );
  const removed = failed
    ? drops.reduce((n, g, i) => n + (t - 4 >= 0.1 + i * 0.152 ? g.count : 0), 0)
    : deleted;
  const dropping = drops[Math.floor((t - 4 - 0.1) / 0.152)];
  const [title, tip, source] = details[index];
  const rows: Parameters<typeof Bars>[0]['rows'][] = [
    [
      ['WildChat-4.8M', 5167182],
      ['Arena 140k', 235869],
      ['Arena 100k', 146197],
    ],
    [
      ['Другие языки', 4816842, '#a4b3c2'],
      ['Русский', 732406, '#4080dc'],
    ],
    [
      ['Допуск', 473520, teal],
      ['Без допуска', 107735, purple],
      ['Удаление', 121713, orange],
      ['Повторы', 29438, orange],
    ],
    [
      ['Каталоги', Math.min(params.M, 28313)],
      ['Игровые шаблоны', Math.min(params.M, 116)],
      ['Материалы', Math.min(params.M, 22)],
    ],
    [
      ['Транскрипты', 46142, orange],
      ['Киношаблоны', 32088, orange],
      ['Каталоги', 28313, orange],
      ['Прочие причины', 15170, orange],
    ],
    [
      ['Допущено', 473520],
      ['Без допуска', 107735, purple],
    ],
  ];
  return (
    <>
      <section className="graphic corpus">
        <div className="corpus-mount">
          <Suspense fallback={<FlatScene t={t} />}>
            {failed ? (
              <FlatScene t={t} />
            ) : (
              <Scene
                active
                timelineT={t}
                onPopFeedback={toast}
                onRemoved={onRemoved}
                onFailure={() => setFailed(true)}
              />
            )}
          </Suspense>
        </div>
        <div className="legend">
          {feedback ||
            (id === 'corpus' ? (
              'WildChat · Arena 140k · Arena 100k'
            ) : index === 0 ? (
              'Языки показаны схематично'
            ) : index === 1 ? (
              '732 406 сообщений · 384 123 диалога'
            ) : index === 4 ? (
              <span>
                <b>Удалено {fmt(removed)} из 121 713</b>
                {dropping ? ' · ' + dropping.label : ' · Осталось ' + fmt(702968 - removed)}
              </span>
            ) : index === 3 && removed > 0 ? (
              <span>
                Удалено {fmt(removed)} · Осталось {fmt(702968 - removed)}
              </span>
            ) : index === 3 ? (
              <span>
                {t < 3.28
                  ? 'Убираем 29 438 повторов и конфликтов.'
                  : 'После удаления 29 438 повторов и конфликтов распределяем 702 968 сообщений.'}
              </span>
            ) : (
              <>
                <span>
                  <i />
                  Допуск
                </span>
                <span>
                  <i style={{ background: purple }} />
                  Без допуска
                </span>
                <span>
                  <i style={{ background: orange }} />
                  Удаление
                </span>
              </>
            ))}
        </div>
      </section>
      <Notes key={index} title={title} tip={tip} source={source}>
        <strong>
          {['5 549 248', '732 406', '702 968', 'M = ' + params.M, '−121 713', '179 818'][index]}
        </strong>
        <p>
          {
            [
              'сообщений пользователей',
              'сообщений с меткой ru',
              'после удаления повторов',
              'примеров на причину, максимум',
              'сообщений при очистке',
              'диалогов с допуском',
            ][index]
          }
        </p>
        <Bars rows={rows[index]} progress={smoothstep(0.02, 0.48, p)} />
      </Notes>
    </>
  );
}
