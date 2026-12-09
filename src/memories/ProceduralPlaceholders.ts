import type { Locale, MemoryItem } from '../app/types.ts';
import type { ThemePalette } from '../themes/themes.ts';

const PLACEHOLDER_TITLES_ZH = [
  '北极星之约',
  '银钻雪夜',
  '星海祈愿',
  '冬日极光',
  '圣诞钟声',
  '星辰漫游',
];

const PLACEHOLDER_TITLES_EN = [
  'North Star Vow',
  'Diamond Snowfall',
  'Starlight Wish',
  'Winter Aurora',
  'Holiday Chimes',
  'Celestial Drift',
];

const PLACEHOLDER_NOTES_ZH = [
  '上传你的私人照片后，点击任意挂饰即可在这里写下专属冬日手记。',
  '所有照片和文字只保留在你的浏览器本地，不会上传任何服务器。',
  '切换树形与星云，可以看到雪花晶框与环形画廊两种展示形态。',
  '试着用右手比出捏合或张掌手势，隔空探索星光中的记忆。',
  '祝你在今年冬天遇见意想不到的温柔与星光。',
  '星愿奇境 · 愿每一次回望都闪耀着微光。',
];

export async function generatePlaceholderMemories(
  theme: ThemePalette,
  locale: Locale
): Promise<MemoryItem[]> {
  const items: MemoryItem[] = [];
  const count = 6;
  const now = Date.now();

  for (let i = 0; i < count; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 640;
    const ctx = canvas.getContext('2d')!;

    // Deep celestial background matching theme
    const grad = ctx.createLinearGradient(0, 0, 512, 640);
    grad.addColorStop(0, theme.bgDeep);
    grad.addColorStop(0.55, theme.bgMid);
    grad.addColorStop(1, theme.auroraTop);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 640);

    // Subtle constellation rings & stars
    ctx.strokeStyle = theme.accent;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(256, 280, 120 + (i % 3) * 24, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(256, 280, 72, 0, Math.PI * 2);
    ctx.stroke();

    // Constellation points + lines
    ctx.globalAlpha = 0.85;
    const pts: Array<[number, number]> = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + i * 0.6;
      const r = 60 + ((k * 37 + i * 29) % 85);
      pts.push([256 + Math.cos(a) * r, 280 + Math.sin(a) * r]);
    }
    ctx.strokeStyle = theme.highlight;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    pts.forEach(([x, y], idx) => {
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();

    for (const [x, y] of pts) {
      ctx.fillStyle = theme.highlight;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center star emblem
    ctx.fillStyle = theme.highlight;
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    const title =
      locale === 'zh-CN' ? PLACEHOLDER_TITLES_ZH[i] : PLACEHOLDER_TITLES_EN[i];
    ctx.fillText(title, 256, 510);

    ctx.globalAlpha = 0.65;
    ctx.font = '14px system-ui, -apple-system, sans-serif';
    ctx.fillText(`No.0${i + 1} · CHRISTMAS REVERIE`, 256, 544);

    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b ?? new Blob()), 'image/png')
    );

    items.push({
      id: `placeholder_${i}`,
      blob,
      title,
      note: PLACEHOLDER_NOTES_ZH[i],
      date: '2026-12-25',
      createdAt: now + i,
      updatedAt: now + i,
      isPlaceholder: true,
    });
  }

  return items;
}
