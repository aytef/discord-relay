/** Die Oberfläche läuft in WebView2 (Windows) oder WebKit (macOS); nur Fensterrahmen und wenige Texte unterscheiden sich. */
export const IS_MAC = /Macintosh|Mac OS X/.test(navigator.userAgent);
