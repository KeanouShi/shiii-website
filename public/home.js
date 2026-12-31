const themeButton = document.querySelector('#theme');
function setTheme(mode) {
  document.documentElement.dataset.mode = mode;
  const label = mode === 'dark' ? '切换到浅色模式' : '切换到深色模式';
  themeButton.title = label;
  themeButton.setAttribute('aria-label', label);
}
let mode = 'light';
try { if (localStorage.getItem('shiii-mode') === 'dark') mode = 'dark'; } catch {}
setTheme(mode);
themeButton.addEventListener('click', () => {
  mode = mode === 'dark' ? 'light' : 'dark';
  setTheme(mode);
  try { localStorage.setItem('shiii-mode', mode); } catch {}
});

const filters = document.querySelectorAll('[data-filter]');
const entries = [...document.querySelectorAll('[data-group]')];
filters.forEach(button => button.addEventListener('click', () => {
  filters.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  const filter = button.dataset.filter;
  entries.forEach(item => item.hidden = filter !== 'all' && item.dataset.group !== filter);
  document.querySelector('#count').textContent = button.textContent + '，' + entries.filter(item => !item.hidden).length + ' 条灵感';
}));

const closeForm = document.querySelector('#close');
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.prepend(closeForm.content.cloneNode(true));
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dialog.close();
  });
});
document.querySelectorAll('[data-open]').forEach(button => {
  button.addEventListener('click', () => {
    const dialog = document.getElementById(button.dataset.open);
    dialog.showModal();
    dialog.scrollTop = 0;
  });
});
