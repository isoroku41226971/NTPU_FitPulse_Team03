(function () {
  const trigger = document.getElementById('account-drawer-trigger');
  const drawer = document.getElementById('account-drawer');

  trigger.addEventListener('click', () => {
    drawer.showModal();
    trigger.setAttribute('aria-expanded', 'true');
  });
  drawer.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus();
  });
  drawer.addEventListener('click', event => {
    if (event.target === drawer && event.clientX >= drawer.getBoundingClientRect().right) drawer.close();
  });

  for (const link of drawer.querySelectorAll('nav a')) {
    if (link.pathname === window.location.pathname) link.setAttribute('aria-current', 'page');
  }
})();
