// A picture of the whole page, drawn from the page itself, so nothing else on the screen can be in it.

const MAX_BYTES = 1024 * 1024; // what the feedback server takes (SHOT_MAX in rosie/playlistfeedback.py)
const MAX_PIXELS = 8_000_000;

/** A JPEG data URL small enough to send. */
function shrink(source, width, height, background) {
  let scale = Math.min(2, Math.sqrt(MAX_PIXELS / (width * height)));
  for (let tries = 0; tries < 8; tries++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const draw = canvas.getContext('2d');
    draw.fillStyle = background;
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(source, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.8);
    if (!url.startsWith('data:image/jpeg')) break;
    if ((url.length - url.indexOf(',')) * 0.75 <= MAX_BYTES) return url;
    scale *= 0.75;
  }
  throw new Error('no picture');
}

/** Copies what's typed and chosen into the markup, which is all that a drawn copy shows. */
function copyValues(from, to) {
  const copies = to.querySelectorAll('input, select, textarea');
  from.querySelectorAll('input, select, textarea').forEach((field, i) => {
    const copy = copies[i];
    if (field.tagName === 'SELECT') {
      // Only the chosen line shows, and the lists can hold hundreds.
      const option = document.createElement('option');
      option.textContent = field.selectedOptions[0]?.textContent ?? '';
      copy.replaceChildren(option);
    } else if (field.type === 'checkbox' || field.type === 'radio') copy.toggleAttribute('checked', field.checked);
    else if (field.tagName === 'TEXTAREA') copy.textContent = field.value;
    else copy.setAttribute('value', field.value);
  });
}

/** A copy always starts at the top of a scrolled list, so its first row is pulled up by as much as she'd scrolled. */
function copyScrolling(from, to) {
  const copies = to.querySelectorAll('ul');
  from.querySelectorAll('ul').forEach((list, i) => {
    if (list.scrollTop) copies[i].firstElementChild.style.marginTop = `${-list.scrollTop}px`;
  });
}

/** Beside the setup, the class scrolls in its own panel. The copy shows all of it, so this returns how tall the page has to be. */
function showWhole(from, to) {
  const panel = from.querySelector('#class');
  if (!panel?.clientHeight || getComputedStyle(panel).overflowY !== 'auto') return 0;
  Object.assign(to.querySelector('#class').style, { position: 'static', height: 'auto', overflow: 'visible' });
  const top = panel.parentElement.getBoundingClientRect().top - from.getBoundingClientRect().top;
  return top + parseFloat(getComputedStyle(panel.parentElement).paddingTop) + panel.scrollHeight + 24;
}

/** The page as it is now, without anything matching `leaveOut`. Rejects in browsers that can't draw one. */
export async function pictureOfPage(leaveOut) {
  const { body } = document;
  const copy = body.cloneNode(true);
  copyValues(body, copy);
  copyScrolling(body, copy);
  copy.querySelectorAll(`script, ${leaveOut}`).forEach((e) => e.remove());
  copy.querySelectorAll('.arrive').forEach((e) => e.classList.remove('arrive')); // or it'd be drawn before it arrives
  const width = document.documentElement.clientWidth;
  const height = Math.ceil(Math.max(body.getBoundingClientRect().height, showWhole(body, copy)));
  const style = document.createElement('style');
  style.textContent = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join('\n');
  const text = new XMLSerializer();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">`
    + `${text.serializeToString(style)}${text.serializeToString(copy)}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  return shrink(img, width, height, getComputedStyle(body).backgroundColor);
}

/** A picture she chose from her device. */
export async function pictureFromFile(file) {
  const bitmap = await createImageBitmap(file);
  return shrink(bitmap, bitmap.width, bitmap.height, '#fff');
}
