import { useEffect, useRef } from 'react';
import breakdown from '../data/bioBreakdown.json';
import cross from '../data/cross.json';
import bio from '../data/bio.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, Switch, type SceneProps } from './common';
import type { attachSkia } from './skia';
import './bio-groups.css';

const groups = [
  { key: 'user', name: 'Только речь пользователя', tags: 'O O O', hue: '#00b68c', shade: '#006a66' },
  { key: 'mixed', name: 'Речь и контекст', tags: 'O B I I O', hue: '#3584ee', shade: '#194eaa' },
  { key: 'context', name: 'Только контекст', tags: 'B I I', hue: '#8861ff', shade: '#372599' },
] as const;
const routes = [
  { key: 'usable', name: 'Берём речь пользователя', action: 'Контекст пропускаем', color: '#008470' },
  { key: 'excluded', name: 'Исключаем из анализа', action: 'Нет речи пользователя', color: '#7761ce' },
  { key: 'undecided', name: 'Откладываем', action: 'Агент не уверен', color: '#b06421' },
] as const;
const totals = routes.map((r) => groups.reduce((n, g) => n + cross.byAgentFlag[g.key][r.key], 0));

function Flows({ p }: { p: number }) {
  const layer = useRef<HTMLCanvasElement>(null);
  const stage = useRef(p);
  stage.current = p;
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    const node = layer.current!;
    let surface: Awaited<ReturnType<typeof attachSkia>> | undefined;
    let closed = false;
    function render() {
      const t = stage.current;
      surface?.draw((kit, canvas, w, h) => {
        const pen = new kit.Paint();
        pen.setAntiAlias(true);
        pen.setStyle(kit.PaintStyle.Stroke);
        pen.setStrokeCap(kit.StrokeCap.Round);
        const track = (x: number, a: number, b: number) => a + (b - a) * x;
        const gap = Math.min(38, h * 0.077);
        const middle = (i: number) => ((i + 0.5) * h) / 3;
        for (const i of [2, 1, 0])
          for (const j of [2, 1, 0]) {
            const start = 0.21 + 0.115 * i + 0.043 * j;
            const u = smoothstep(start, start + 0.25, t);
            if (!u) continue;
            const n = cross.byAgentFlag[groups[i].key][routes[j].key];
            const lineWidth = Math.min(h / 13, gap * 0.88) * Math.sqrt(n / totals[0]) + 1.1;
            const y0 = middle(i) + (j - 1) * gap,
              y1 = middle(j) + (i - 1) * gap;
            const path = new kit.PathBuilder();
            // Split the cubic at t=u, so both the advancing tip and the
            // completed band follow the same path during playback.
            const x = (s: number) => w * (1.38 * s - 1.14 * s * s + 0.76 * s * s * s);
            const y = (s: number) => track(s * s * (3 - 2 * s), y0, y1);
            path.moveTo(0, y0);
            path.cubicTo(0.46 * w * u, y0, w * (0.92 * u - 0.38 * u * u), track(u * u, y0, y1), x(u), y(u));
            const curve = path.detach();
            path.delete();
            const shader = kit.Shader.MakeLinearGradient(
              [0, 0],
              [w, 0],
              [kit.parseColorString(groups[i].hue), kit.parseColorString(routes[j].color)],
              null,
              kit.TileMode.Clamp,
            );
            pen.setShader(shader);
            pen.setStrokeWidth(lineWidth);
            pen.setAlphaf(0.56);
            canvas.drawPath(curve, pen);
            pen.setStyle(kit.PaintStyle.Fill);
            pen.setAlphaf(0.97);
            for (let k = 0; k < 6; k++) {
              const q = (u + 0.73 * (t - start) - k / 6) % 1;
              if (q >= 0 && q <= u) canvas.drawCircle(x(q), y(q), Math.min(3, lineWidth * 0.38 + 0.8), pen);
            }
            pen.setStyle(kit.PaintStyle.Stroke);
            pen.setShader(null);
            shader.delete();
            curve.delete();
          }
        pen.delete();
      });
    }
    refresh.current = render;
    const observer = new ResizeObserver(render);
    observer.observe(node);
    import('./skia')
      .then(async ({ attachSkia }) => {
        const value = await attachSkia(node);
        if (closed) {
          value.dispose();
          return;
        }
        surface = value;
        render();
      })
      .catch(() => {
        if (!closed) node.dataset.skia = 'fallback';
      });
    return () => {
      closed = true;
      observer.disconnect();
      surface?.dispose();
    };
  }, []);
  useEffect(() => refresh.current(), [p]);
  return <canvas ref={layer} aria-hidden="true" />;
}

const { user, mixed, context } = breakdown;
const branches = [
  [
    {
      title: 'Короткие, без запуска сети',
      n: user.bypass,
      tags: '',
      color: 'user',
    },
    {
      title: 'Сеть не нашла контекста',
      n: user.n - user.bypass,
      tags: 'OOO',
      color: 'user',
    },
  ],
  [
    { title: 'Один фрагмент контекста', ...mixed.fragments[1], tags: 'OOBIIO', color: 'mixed' },
    { title: 'Два и более фрагмента', ...mixed.fragments[2], tags: 'OOBIOBI', color: 'mixed' },
  ],
  [{ title: 'Контекст занимает всё сообщение', ...context.fragments[1], tags: 'BIII', color: 'context' }],
];
function SplitGroups({ p }: { p: number }) {
  const out = smoothstep(0.51, 0.565, p);
  return (
    <div className="route-split" style={{ opacity: 1 - out }}>
      {branches.map((pair, i) => (
        <div key={i} className="route-pair">
          {pair.map((d, j) => {
            const t = smoothstep(0.065 + 0.048 * i + 0.049 * j, 0.209 + 0.048 * i + 0.049 * j, p);
            const move = (1 - t) * (j ? -162 : -63);
            return (
              <div
                key={d.title}
                className={'route-part route-' + d.color}
                style={{ opacity: t, transform: 'translateX(' + move + '%)' }}
              >
                <i
                  aria-hidden="true"
                  style={{
                    width: 48 + 51 * Math.sqrt(d.n / (user.n - user.bypass)) + '%',
                    transform:
                      'scale(' + (0.4 + 0.6 * t) + ') scaleX(' + (1 + Math.sin(Math.PI * t) * 0.32) + ')',
                  }}
                ></i>
                <div style={{ opacity: smoothstep(0.42, 1, t) }}>
                  <b>{d.title}</b>
                  <strong>{fmt(d.n)}</strong>
                  <small>
                    {d.tags
                      ? [...d.tags].map((tag, k) => (
                          <em key={k} data-role={tag}>
                            {tag}
                          </em>
                        ))
                      : 'До 5 слов без признаков вставки'}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function BioGroups({ p, seek }: SceneProps) {
  const phase = p < 0.565 ? 0 : 1;
  const flow = Math.max(0, (p - 0.47) / 0.53);

  return (
    <>
      <section className="graphic centered bio-groups">
        <Switch
          values={['Что выделила BIO', 'Что берём в анализ']}
          selected={phase}
          change={(i) => seek(i ? 1 : 0.43)}
        />
        <div className="route-heading">
          <h2>Разметка BIO</h2>
          {phase === 0 ? (
            <h2 className="route-question">Как разделились сообщения</h2>
          ) : (
            <>
              <span>473 520 сообщений</span>
              <h2>Решение агента GPT-6</h2>
            </>
          )}
        </div>
        <div className="route-field" data-phase={phase}>
          <div className="route-col">
            {groups.map(({ key, name, tags }, i) => {
              const n = bio[key],
                u = smoothstep(0.001 + i * 0.023, 0.08 + i * 0.023, p);
              return (
                <div
                  key={key}
                  className={'route-source route-' + key}
                  style={{
                    transform: 'translateY(' + (1 - u) * (1 - i) * 70 + '%)',
                    opacity: 0.25 + 0.75 * u,
                  }}
                >
                  <i
                    style={{
                      width: (0.43 + 0.57 * Math.sqrt(n / bio.user)) * 100 + '%',
                      scale: 0.7 + 0.3 * u,
                    }}
                  />
                  <div>
                    <b>{name}</b>
                    <strong>{fmt(n)}</strong>
                    <span>{fmt((100 * n) / cross.n, 1)} %</span>
                    <small>
                      {tags.split(' ').map((v, k) => (
                        <em key={k} data-role={v}>
                          {v}
                        </em>
                      ))}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
          {phase === 0 ? (
            <SplitGroups p={p} />
          ) : (
            <>
              <div className="route-stream">
                <Flows p={flow} />
              </div>
              <div className="route-col">
                {routes.map(({ key, color, name, action }, i) => {
                  const u = smoothstep(0.28 + 0.048 * i, 0.56 + 0.048 * i, flow);
                  return (
                    <div
                      className="route-dest"
                      key={key}
                      style={{ borderColor: color, opacity: 0.16 + 0.84 * u, scale: 0.95 + 0.05 * u }}
                    >
                      <b>{name}</b>
                      <strong style={{ color }}>{fmt(totals[i])}</strong>
                      <small>{action}</small>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
        <p className="caption">
          {phase === 0 ? (
            <>
              <b>B начинает фрагмент контекста, I продолжает его, O отмечает речь пользователя.</b> В
              последовательности O O B I O B I видны два фрагмента контекста. Между ними пользователь снова
              говорит сам.
            </>
          ) : (
            <>
              <b>Все {fmt(cross.n)} сообщений остаются в корпусе.</b> В {fmt(totals[0])} из них GPT-6 выделил
              речь пользователя без сомнений. Проверим обе разметки на сообщениях, которые прочитал человек.
            </>
          )}
        </p>
      </section>
      <Notes
        title="Две разметки одних сообщений"
        source="bio/spans.parquet · agent/agent.parquet · agent/agent_spans.parquet"
        tip={
          <>
            <h3>Как получаются три группы</h3>
            <p>
              Модель RuModernBERT оценивает метки токенов. Функция spans_from_tags собирает отрезки B и I, а
              refine уточняет их границы у концов предложений и переносов строк. После объединения соседних
              отрезков проверяем, есть ли вне них текст помимо пробелов. Темы разговора для этого не нужны.
            </p>
            <p>
              Короткие сообщения без признаков вставки или кода проходят через bypass. Контекст для них пуст
              по правилу, нейросеть их не размечала. Буквы под группами показывают примеры
              последовательностей.
            </p>

            <h3>Почему потоки разделяются</h3>
            <p>
              Например, в группе «Только контекст» BIO не видит речи пользователя. Агент находит её и не
              отмечает ошибок в {fmt(cross.byAgentFlag.context.usable)} из {fmt(bio.context)} сообщений.
              Поэтому нельзя исключать группу целиком по результату BIO.
            </p>
            <p>
              Толщина линий зависит от квадратного корня из числа сообщений. В таблице — точные размеры всех
              девяти пересечений.
            </p>
          </>
        }
      >
        <table className="route-table">
          <thead>
            <tr>
              <th>BIO</th>
              <th>Берём</th>
              <th>Искл.</th>
              <th>Сомнение</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ key }, i) => (
              <tr key={key}>
                <td>{['Речь', 'Оба', 'Контекст'][i]}</td>
                {routes.map((r) => (
                  <td key={r.key}>{fmt(cross.byAgentFlag[key][r.key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Границы речи и контекста полностью совпали в {fmt(cross.sameBoundaries)} сообщениях. Совпадение двух
          моделей само по себе не гарантирует правильную разметку.
        </p>
      </Notes>
    </>
  );
}
