// ===== Запуск Life RPG 2.0 — после загрузки всех модулей =====
// Незавершённое занятие открывается снова после перезагрузки; итоги и полка — с главного экрана.
(function boot() {
  const T = getState().training;
  const f = ui.flow;
  if (f?.kind === 'workout' && T.map.get(f.woId)?.status === 'open') ui.screen = 'flow';
  else ui.flow = null;
  applyUi();
  render();
  renderAuth();
  ensureActivation();
  loadPhotos();
})();
