(function () {
  const dialog = document.getElementById('report-lightbox');
  const image = document.getElementById('report-lightbox-image');
  const caption = document.getElementById('report-lightbox-caption');
  if (!dialog || !image || !caption || typeof dialog.showModal !== 'function') return;

  let activeTrigger = null;

  document.addEventListener('click', event => {
    const trigger = event.target.closest('.report-photo-trigger');
    if (!trigger) return;
    event.preventDefault();
    activeTrigger = trigger;
    image.src = trigger.dataset.lightboxSrc || trigger.getAttribute('href');
    image.alt = trigger.dataset.lightboxAlt || (document.documentElement.lang === 'en' ? 'On-site photo' : '現場照片');
    caption.textContent = image.alt;
    dialog.showModal();
  });

  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  dialog.addEventListener('close', () => {
    image.removeAttribute('src');
    activeTrigger?.focus();
    activeTrigger = null;
  });
})();
