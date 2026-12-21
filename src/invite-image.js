const WIDTH = 586;
const LEFT = 64;
const colors = ['#b4d9c8', '#f0cb8a', '#f6b2a2', '#c3c2ec', '#b9d5ed'];

function image(file) {
  const asset = new Image();
  asset.src = `${import.meta.env.BASE_URL}brand/${file}`;
  return asset.decode().then(() => asset);
}

function font(ctx, size, weight = 800) {
  ctx.font = `${weight} ${size}px Manrope, system-ui, sans-serif`;
  ctx.letterSpacing = `${-size * 0.035}px`;
}

function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  const letters = new Intl.Segmenter().segment(text);
  let result = '';
  for (const { segment } of letters) {
    if (ctx.measureText(result + segment + '…').width > width) break;
    result += segment;
  }
  return result.trimEnd() + '…';
}

function drawTitle(ctx, title) {
  const words = title.trim().split(/\s+/);
  for (let size = 96; size >= 48; size -= 4) {
    font(ctx, size);
    const lines = [''];
    for (const word of words) {
      const next = `${lines.at(-1)} ${word}`.trim();
      if (lines.at(-1) && ctx.measureText(next).width > WIDTH) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    const step = size * 1.1;
    if (size > 48 && (lines.length * step > 230 || lines.some(line => ctx.measureText(line).width > WIDTH))) continue;
    if (lines.length > 4) lines.splice(3, Infinity, lines.slice(3).join(' '));
    lines.forEach((line, i) => ctx.fillText(fit(ctx, line, WIDTH), LEFT, 272 + (i - (lines.length - 1) / 2) * step));
    break;
  }
}

function drawMembers(ctx, names) {
  const rows = [[]];
  const gap = 28;
  const column = (WIDTH - gap) / 2;
  const indent = 66;
  let used = 0;
  font(ctx, 34, 600);
  for (const name of names) {
    const label = fit(ctx, name.trim(), column - indent);
    const width = names.length === 4 ? column : indent + ctx.measureText(label).width;
    if (used + width > WIDTH) {
      if (rows.length === 2) break;
      rows.push([]);
      used = 0;
    }
    rows.at(-1).push({ label, x: LEFT + used });
    used += width + gap;
  }
  let remaining = names.length - rows.flat().length;
  if (remaining && used + ctx.measureText(`+${remaining}`).width > WIDTH) {
    used = rows.at(-1).pop().x - LEFT;
    remaining++;
  }
  let index = 0;
  rows.forEach((row, r) => {
    const y = 492 + (r - (rows.length - 1) / 2) * 78;
    for (const { label, x } of row) {
      ctx.fillStyle = colors[index++ % colors.length];
      ctx.beginPath();
      ctx.arc(x + 26, y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#14251d';
      ctx.textAlign = 'center';
      font(ctx, 28);
      ctx.fillText(Array.from(label)[0].toUpperCase(), x + 26, y, 40);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f1f0eb';
      font(ctx, 34, 600);
      ctx.fillText(label, x + indent, y);
    }
    if (remaining && r === rows.length - 1) {
      ctx.fillStyle = '#b4d9c8';
      ctx.fillText(`+${remaining}`, LEFT + used, y);
    }
  });
}

export async function inviteImage({ name, members }) {
  const [background, logo] = await Promise.all([
    image('invite.jpg'), image('icon-192.png'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(background, 0, 0);
  ctx.drawImage(logo, LEFT - 9, 44, 70, 70);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#b4d9c8';
  font(ctx, 42);
  ctx.fillText('Splitcount', LEFT + 68, 79);
  ctx.fillStyle = '#f1f0eb';
  drawTitle(ctx, name);
  drawMembers(ctx, members.map(member => member.name));
  for (const quality of [0.82, 0.68, 0.5]) {
    const image = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (image && image.length <= 250000) return image;
  }
  throw new Error('No se pudo preparar la vista previa.');
}
