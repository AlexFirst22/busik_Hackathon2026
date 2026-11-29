import './tabs';
import './layer';
import './spike-session';
import './checks';
import './scenarios';
import './panel-port';
import { startAutorun } from './autorun';

console.info('[background] service worker started');
void startAutorun();
