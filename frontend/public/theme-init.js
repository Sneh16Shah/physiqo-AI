try {
  if (localStorage.getItem('physiqo-theme') === 'dark') {
    document.documentElement.classList.add('dark');
  }
} catch (_) {}
