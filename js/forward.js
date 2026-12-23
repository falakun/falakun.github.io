// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun - Copyright (c) 2026 Hashim Abdul. All rights reserved.
// Falakun moved from falakun.github.io to falakun.pages.dev. On the old address, every link opens the same path,
// query and hash on the new one; on falakun.pages.dev this does nothing.
(function () {
  if (/\.github\.io$/.test(location.hostname)) location.replace('https://falakun.pages.dev' + location.pathname + location.search + location.hash);
})();
