import { Canvas, Path2D } from 'nsh';

import { iconPaths } from './iconPaths';

export function Icon(props: { name: keyof typeof iconPaths; color: string; size: number }) {
  return <Canvas accessible={false} style={{ width: props.size, height: props.size, pointerEvents: 'none', flexShrink: 0 }}
    draw={(ctx, size) => {
      ctx.scale(size.width / 24, size.height / 24);
      ctx.strokeStyle = props.color;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const path of iconPaths[props.name]) ctx.stroke(new Path2D(path));
    }} />;
}

const leaves = [
  [25, 40, -27], [26, 52, -53], [31, 65, -70], [39, 77, -88], [51, 87, -104],
  [28, 58, 49], [35, 72, 35], [46, 83, 21], [57, 90, 11],
] as const;

export function Laurels(props: { color: string }) {
  return <Canvas accessible={false} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    draw={(ctx, size) => {
      const scale = Math.min(size.width / 200, size.height / 116);
      ctx.translate((size.width - 200 * scale) / 2, (size.height - 116 * scale) / 2);
      ctx.scale(scale, scale);
      ctx.globalAlpha = .8;
      ctx.fillStyle = props.color;
      ctx.strokeStyle = props.color;
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      const stem = new Path2D('M65 93 C43 87 22 67 25 36');
      for (const mirror of [false, true]) {
        ctx.save();
        ctx.translate(mirror ? 204 : -4, -5);
        if (mirror) ctx.scale(-1, 1);
        ctx.stroke(stem);
        for (const [x, y, angle] of leaves) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle * Math.PI / 180);
          ctx.beginPath();
          ctx.moveTo(0, 1);
          ctx.bezierCurveTo(-5, -4, -4, -12, 0, -17);
          ctx.bezierCurveTo(4, -12, 5, -4, 0, 1);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }
    }} />;
}

export function ReviewStamp(props: { ink: string }) {
  return <Canvas accessible={false} style={{ width: 48, height: 48, pointerEvents: 'none' }} draw={(ctx, size) => {
    ctx.scale(size.width / 56, size.height / 56);
    ctx.translate(28, 28);
    ctx.rotate(-14 * Math.PI / 180);
    ctx.translate(-28, -28);
    ctx.strokeStyle = props.ink;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([36, 1, 15, 1, 41, 1, 48, 1]);
    ctx.beginPath();
    ctx.arc(28, 28, 23, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = .8;
    ctx.globalAlpha = .56;
    ctx.beginPath();
    ctx.arc(28, 28, 19.5, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D('M16 19l4 3 M15 27l4 3 M19 33l-4 8 M24 21h16 M30 17l3 3 M26 23q3 5 13 8 M36 23q-3 5-13 9 M27 32q0 6-3 10 M37 31v10 M28 34h8 M28 38h8'));
  }} />;
}
