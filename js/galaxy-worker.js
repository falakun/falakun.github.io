// SPDX-License-Identifier: LicenseRef-Proprietary
// Falakun front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
// Bakes the face-on Milky Way illustration off the main thread, so the page stays responsive.
import { bakeGalaxy } from './galaxy.js';

self.onmessage = (e) => {
  const { n, stars, id } = e.data, { rgba } = bakeGalaxy(n, stars);
  self.postMessage({ id, n, rgba }, [rgba.buffer]);
};
