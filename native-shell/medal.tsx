import {
  Animated, Canvas, Path2D, cleanup, createAnimatedValue, effect, reduceMotion, windowSize,
  type CanvasNumber, type CanvasRenderingContext2D,
} from 'nsh';

import type { Achievement } from '../src/studyProgress';

const gold = '#FFD98A';
const amber = '#C58442';
const darkGold = '#6F401A';
const paper = '#FFF3CE';
const sealColors = [gold, '#FFF3D1', '#E9A361', '#FF917A'];
const medalOutline = 'M0 -79L54 -60L77 -9L63 47L19 72L0 92L-19 72L-63 47L-77 -9L-54 -60Z';
const medalInset = 'M0 -62L43 -47L61 -7L49 35L14 55L0 69L-14 55L-49 35L-61 -7L-43 -47Z';
const medalMarks: Record<Achievement, string> = {
  firstReview: 'M0 -35Q5 -9 31 -4Q5 1 0 29Q-5 1 -31 -4Q-5 -9 0 -35Z M26 -33V-19M19 -26H33M-25 13V25M-31 19H-19',
  clearQueue: 'M-32 -4L-10 18L33 -25M-27 29H27',
  weekStreak: 'M0 -41Q25 -23 25 -2L34 -12Q43 24 13 33Q-9 41 -27 23Q-46 3 -23 -24Q-23 -12 -16 -9Q-16 -27 0 -41Z M2 33Q-17 26 -10 11Q-4 2 3 -5Q4 8 13 13Q18 27 2 33Z',
  monthStreak: 'M-34 -20L-20 -8L0 -32L20 -8L34 -20L26 19H-26Z M-25 28H25',
};

const particles = Array.from({ length: 40 }, (_, index) => {
  const size = 1.8 + (index * 13) % 5;
  return { angle: index * 2.39996, speed: 78 + (index * 61) % 156, color: sealColors[index % sealColors.length] ?? gold,
    path: `M0 ${-size * 2.7}L${size} 0L0 ${size * 1.6}L${-size} 0Z` };
});

function filled(ctx: CanvasRenderingContext2D, path: string, color: CanvasRenderingContext2D['fillStyle']) {
  ctx.fillStyle = color;
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- Canvas fills the given path.
  ctx.fill(new Path2D(path));
}

function outlined(ctx: CanvasRenderingContext2D, path: string, color: string, width: number, alpha: CanvasNumber = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.stroke(new Path2D(path));
}

function ring(ctx: CanvasRenderingContext2D, radius: CanvasNumber, color: string, width: number, alpha: CanvasNumber) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, 2 * Math.PI);
  ctx.stroke();
}

export function Medal(props: { award: Achievement; accent: string }) {
  const time = createAnimatedValue(reduceMotion() ? 1 : 0);
  effect(() => {
    if (reduceMotion()) {
      time.set(1);
      return;
    }
    const play = Animated.timing(time, { toValue: 1, duration: 2100, easing: 'linear' });
    void play.start();
    cleanup(() => play.stop());
  });
  const motion = (inputRange: number[], outputRange: number[]) => time.interpolate({ inputRange, outputRange });
  const medalY = motion([0, .11, .23, .30, .43, 1], [-92, -57, 9, -8, 0, 0]);
  const medalTilt = motion([0, .23, .29, .46], [-.35, .03, -.07, 0]);
  const medalScale = motion([0, .12, .23, .29, .39, .56], [.34, .58, 1.19, .92, 1.055, 1]);
  const medalOpacity = motion([0, .06, .17], [.25, .7, 1]);
  const ringRadius = motion([.22, .86], [50, 230]);
  const ringOpacity = motion([.22, .26, .50, .80], [0, .9, .26, 0]);
  const echoRadius = motion([.30, .92], [58, 200]);
  const echoOpacity = motion([.28, .34, .52, .86], [0, .58, .26, 0]);
  const flareOpacity = motion([.20, .24, .38], [0, .78, 0]);
  const sparksOpacity = motion([.22, .31, .68, 1], [0, 1, .72, 0]);
  const sheen = motion([.34, .65], [-113, 114]);
  const times = [.23, .28, .35, .44, .54, .65, .77, .89, 1];
  const sparks = particles.map(({ angle, speed, color, path }) => {
    const travel = (t: number) => (1 - Math.exp(-4.5 * (t - .23))) * speed;
    return { color, path, x: motion(times, times.map((t) => Math.cos(angle) * travel(t))),
      y: motion(times, times.map((t) => Math.sin(angle) * travel(t) + (t - .23) ** 2 * 250)),
      tilt: motion([.23, 1], [angle, angle + .77 * 4]) };
  });
  return <Canvas accessible={false} style={{ width: '100%', height: Math.min(windowSize().width * .84, 354), pointerEvents: 'none' }}
    draw={(ctx, size) => {
      ctx.translate(size.width / 2, size.height / 2);
      const scale = Math.min(size.width / 360, 1.15);
      ctx.scale(scale, scale);
      outlined(ctx, 'M0 -143L3 -100L100 -100L72 -72L145 0L76 2L98 96L62 63L0 144L-3 99L-99 98L-72 72L-145 0L-75 -2L-98 -98L-62 -63Z', gold, 1, .11);
      ring(ctx, 111, amber, 1, .31);
      ring(ctx, 123, amber, 1, .16);
      if (!reduceMotion()) {
        ring(ctx, ringRadius, paper, 2, ringOpacity);
        ring(ctx, echoRadius, props.accent, 1, echoOpacity);
        ctx.globalAlpha = flareOpacity;
        filled(ctx, 'M-200 0L-62 -4L0 -150L7 -9L200 0L60 6L0 154L-8 8Z', paper);
        ctx.globalAlpha = sparksOpacity;
        for (const { x, y, tilt, color, path } of sparks) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(tilt);
          filled(ctx, path, color);
          ctx.restore();
        }
      }
      ctx.translate(0, medalY);
      ctx.rotate(medalTilt);
      ctx.scale(medalScale, medalScale);
      ctx.globalAlpha = medalOpacity;
      filled(ctx, 'M-61 28L-74 91L-40 75L-27 108L-8 61M61 28L74 91L40 75L27 108L8 61', '#A73E3B');
      outlined(ctx, 'M-56 40L-64 78L-41 67M56 40L64 78L41 67', '#F88B74', 2, medalOpacity);
      const outer = ctx.createLinearGradient(-65, -78, 68, 82);
      [paper, gold, darkGold, gold, amber].forEach((color, i) => outer.addColorStop(i / 4, color));
      filled(ctx, medalOutline, outer);
      const inset = ctx.createLinearGradient(0, -65, 0, 68);
      ['#52371F', '#231A17', '#4C3021'].forEach((color, i) => inset.addColorStop(i / 2, color));
      filled(ctx, medalInset, inset);
      outlined(ctx, medalInset, gold, 1.4, medalOpacity.mul(.75));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      outlined(ctx, medalMarks[props.award], paper, 4.2, medalOpacity);
      if (!reduceMotion()) {
        ctx.save();
        ctx.clip(new Path2D(medalOutline));
        ctx.translate(sheen, 0);
        ctx.globalAlpha = medalOpacity.mul(.23);
        filled(ctx, 'M-39 102L-7 102L53 -91L20 -91Z', paper);
        ctx.restore();
      }
      outlined(ctx, 'M-27 -52L0 -62L14 -56M46 41L14 57L0 71L-14 57M-72 -9L-52 -56', paper, 1.6, medalOpacity.mul(.74));
    }} />;
}
