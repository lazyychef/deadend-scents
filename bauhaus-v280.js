/* Preview UI only. No catalogue, price or order processing changes. */
(() => {
  const packs = document.getElementById('packsGrid');
  function enhancePacks() {
    packs?.querySelectorAll('.pack-card > ul').forEach(ul => {
      const details = document.createElement('details');
      details.className = 'pack-details';
      const summary = document.createElement('summary');
      summary.textContent = 'View included fragrances (' + ul.children.length + ')';
      ul.before(details);
      details.append(summary, ul);
    });
  }
  if (packs) {
    enhancePacks();
    new MutationObserver(enhancePacks).observe(packs,{childList:true});
  }
  document.addEventListener('error', e => {
    const image = e.target;
    if (image instanceof HTMLImageElement && image.closest('.sketch-image')) {
      image.parentElement.classList.add('image-failed');
      image.hidden = true;
    }
  }, true);
  document.querySelector('.header-actions a[href="#search"]')?.addEventListener('click', () => {
    document.getElementById('search')?.focus({preventScroll:true});
  });
})();
