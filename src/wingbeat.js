// The file a page loads: <script type="module" src="wingbeat.js"></script>. The engine is in motion.js, its styles in motion.css.
import './style.js';
import './painter.js'; // motion.js imports it too; named here, it is asked for together with motion.js instead of after it
export { play, lead, pause, seek, refresh, scan, addMove, addEffect, ground, poster, unveil, stats } from './motion.js'; // the whole public API
