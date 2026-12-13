import { createApp } from "./app";
import { bindLangSwitcher, initI18n } from "./i18n";

initI18n();
bindLangSwitcher();

const params = new URLSearchParams(location.search);
const wsUrl = params.get("ws") || `ws://${location.hostname}:8765`;

createApp(wsUrl).start();
