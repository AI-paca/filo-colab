import { H4_DATA } from '../data/researchData';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, Switch, type SceneProps } from './common';
import './score.css';

const { start1, start2, dialogs } = H4_DATA.tone;
const windows = [start1, start2];
const starts = ['С 1-го', 'Со 2-го'];
const signed = (v: number) => (v < 0 ? '−' : '+') + fmt(Math.abs(v), 2);
const inside = (d: typeof start1, margin: number) => d.lo90 > -margin && d.hi90 < margin;

// Exact sign test under P(up | change) = 1/2. Recursion avoids factorials.
const outcomes = windows.map(({ up, down }) => {
  const n = up + down;
  const probabilities = [2 ** -n];
  for (let k = 1; k <= n; k++) probabilities.push((probabilities[k - 1] * (n - k + 1)) / k);
  return probabilities;
});

function Signs({ p }: { p: number }) {
  const show = smoothstep(0.17, 0.28, p);
  return (
    <div className="score-signs">
      <p>
        Шкала условная, поэтому учитываем только направление. <b>Критерий знаков</b> сравнивает рост и
        снижение, пропуская ничьи.
      </p>
      <div className="score-probability" style={{ opacity: show }}>
        {windows.map(({ up, down, p: prob }, i) => {
          const bars = outcomes[i],
            max = Math.max(...bars);
          return (
            <div key={i}>
              <div className="score-histogram" aria-hidden="true">
                {bars.map((v, k) => (
                  <i
                    key={k}
                    className={k >= up ? 'score-up' : ''}
                    style={{
                      height: (v / max) * 100 * show + '%',
                      opacity: k >= up ? 0.3 + 0.7 * smoothstep(0.26, 0.38, p) : 0.38,
                    }}
                  />
                ))}
              </div>
              <div>
                <small>{starts[i]} хода</small>
                <strong>
                  {up} из {up + down}
                </strong>
                <b>p = {fmt(prob, 3)}</b>
              </div>
            </div>
          );
        })}
      </div>
      <p className="score-key" style={{ opacity: show }}>
        Оранжевым выделена вероятность получить столько же или больше случаев роста, если оба направления
        равновероятны.
      </p>
    </div>
  );
}

function Equivalence({ p, margin }: { p: number; margin: number }) {
  const span = Math.max(18, margin + 3);
  const x = (v: number) => 50 + (50 * v) / span;
  const low = x(-margin),
    high = x(margin);
  const fill = smoothstep(0.54, 0.67, p);
  return (
    <div className="score-equivalence">
      <p>
        <b>Проверяем эквивалентность двумя односторонними тестами (TOST).</b> Весь 90%-й доверительный
        интервал разности долей должен лежать между −{margin} и +{margin} п. п.
      </p>
      <div className="score-band">
        <div className="score-bounds">
          <span style={{ right: 100 - low + '%' }}>−{margin}</span>
          {margin >= 4 && <span style={{ left: '50%', transform: 'translateX(-50%)' }}>0</span>}
          <span style={{ left: high + '%' }}>+{margin}</span>
        </div>
        <div
          className="score-region"
          style={{ left: x(-margin * fill) + '%', width: (high - low) * fill + '%' }}
        />
        <div className="score-midline" />
        {windows.map((d, i) => {
          const extension = smoothstep(0.625 + i * 0.055, 0.755 + i * 0.055, p);
          const a = x(d.delta + (d.lo90 - d.delta) * extension);
          const b = x(d.delta + (d.hi90 - d.delta) * extension);
          return (
            <div key={i} className="score-row" data-ok={inside(d, margin)}>
              <div className="score-delta">
                <span>{starts[i]}</span>
                <b>{signed(d.delta)} п. п.</b>
              </div>
              <div
                className="score-whisker"
                style={{ left: a + '%', width: b - a + '%', opacity: extension }}
              />
              <b
                className="score-estimate"
                style={{ left: x(d.delta) + '%', opacity: smoothstep(0.565, 0.65, p) }}
              />
              {[a, b].map((v, j) => (
                <small key={j} style={{ left: v + '%', opacity: smoothstep(0.6, 1, extension) }}>
                  {signed(j ? d.hi90 : d.lo90)}
                </small>
              ))}
            </div>
          );
        })}
      </div>
      <p className="score-key">
        Из доли диалогов с ростом вычитаем долю со снижением. С первого хода получаем 100 × ({start1.up} −{' '}
        {start1.down}) / {dialogs} ≈ {signed(start1.delta)} п. п.
      </p>
    </div>
  );
}

export function Score({ p, params, seek }: SceneProps) {
  const margin = params.tostMarginPp;
  const test = p >= 0.49;
  const removed = smoothstep(0.14, 0.24, p) * (1 - smoothstep(0.48, 0.56, p));
  const passed = windows.filter((d) => inside(d, margin)).length;
  const summary = [
    'Ни один интервал не поместился',
    'Только один интервал поместился',
    'Оба интервала поместились',
  ][passed];
  return (
    <>
      <section className="graphic centered score-check">
        <Switch
          values={['Рост встречается чаще?', 'Велика ли разница?']}
          selected={Number(test)}
          change={(v) => seek(v ? 1 : 0.4)}
        />
        <div className="score-compare">
          <div className="score-labels">
            <span>Балл</span>
            <div>
              <span>↓ Снизился</span>
              <span style={{ opacity: 1 - 0.6 * removed }}>Без изменений</span>
              <span>↑ Вырос</span>
            </div>
          </div>
          {windows.map(({ up, down, zero }, i) => {
            const total = dialogs - zero * removed;
            const appear = smoothstep(0.01 + i * 0.04, 0.1 + i * 0.04, p);
            return (
              <div className="score-line" key={i}>
                <span>{starts[i]} хода</span>
                <div
                  className="score-track"
                  aria-label={'Снижение ' + down + ', без изменений ' + zero + ', рост ' + up}
                  style={{ clipPath: 'inset(0 ' + (1 - appear) * 50 + '% round 7px)' }}
                >
                  <b className="score-down" style={{ width: (100 * down) / total + '%' }}>
                    {down}
                  </b>
                  <b
                    className="score-zero"
                    style={{ width: (100 * zero * (1 - removed)) / total + '%', opacity: 1 - removed }}
                  >
                    {zero}
                  </b>
                  <b className="score-up" style={{ width: (100 * up) / total + '%' }}>
                    {up}
                  </b>
                </div>
              </div>
            );
          })}
        </div>
        <div className="score-explanation">
          <div style={{ opacity: 1 - smoothstep(0.445, 0.49, p) }} aria-hidden={test}>
            <Signs p={p} />
          </div>
          <div style={{ opacity: smoothstep(0.49, 0.54, p) }} aria-hidden={!test}>
            <Equivalence p={p} margin={margin} />
          </div>
        </div>
        <div className="score-conclusion">
          {!test ? (
            <b>
              {p < 0.245
                ? 'Сравним каждый из двух начальных ходов с последним.'
                : 'В обоих сравнениях балл снижался чаще, чем рос. Доказательств перевеса роста нет.'}
            </b>
          ) : p < 0.795 ? (
            <b>Возвращаем все {dialogs} диалога. Для разности долей важны и те, в которых балл сохранился.</b>
          ) : (
            <>
              <b>
                {summary} в границы ±{margin} п. п.
              </b>
              <p>
                Это иллюстрация. Порог ±15 п. п. выбрали после просмотра данных. Человек не проверял метки
                тона GPT‑6.
              </p>
            </>
          )}
        </div>
      </section>
      <Notes
        title="Изменение балла обращения"
        source="H4.1 · tone_drift.csv · 94 диалога"
        tip={
          <>
            <h3>Две односторонние проверки</h3>
            <p>
              Один тест проверяет, что разность выше нижней границы, второй — что она ниже верхней. Для
              каждого диалога берём +100 при росте, −100 при снижении и 0 при равенстве. Среднее даёт разность
              долей в процентных пунктах.
            </p>
            <p>
              При уровне значимости 5 % обе проверки проходят, если 90%-й доверительный интервал целиком
              внутри границ. Для интервала используем распределение Стьюдента с {dialogs - 1} степенями
              свободы.
            </p>
            <p>
              В статье порог ±15 п. п. выбрали после просмотра данных. Настройка MARGIN_PP меняет границы на
              графике.
            </p>
            <p>
              Балл вырос и при переходе от просьбы к другому акту. Рост сам по себе не доказывает переход к
              команде или снижение вежливости.
            </p>
          </>
        }
      >
        <p>
          Во всех {dialogs} диалогах GPT‑6 дал по одной метке каждому ходу. Сравниваем с последним ходом того
          же диалога.
        </p>
        {windows.map((d, i) => (
          <div key={i} className="score-note">
            <h3>{starts[i]} хода</h3>
            <p>
              Критерий знаков · {d.up} случаев роста из {d.up + d.down} изменений, p = {fmt(d.p, 3)}.
            </p>
            <p>
              100 × ({d.up} − {d.down}) / {dialogs} ≈ {signed(d.delta)} п. п.
            </p>
            <p>
              90%-й интервал от {signed(d.lo90)} до {signed(d.hi90)} п. п.{' '}
              {inside(d, margin) ? 'целиком внутри' : 'выходит за границы'} ±{margin} п. п.
            </p>
            {margin === 15 && <p>TOST · p = {fmt(d.pt, 4)}</p>}
          </div>
        ))}
      </Notes>
    </>
  );
}
