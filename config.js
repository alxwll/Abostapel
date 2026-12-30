'use strict';

// Dropbox-Sicherung: ausgeblendet, solange kein App-Key eingetragen ist. Der Key ist nicht geheim.
// Einrichten: https://www.dropbox.com/developers/apps, „Scoped access“ und „App folder“ wählen, unter Permissions
// files.metadata.read, files.content.read und files.content.write anhaken, unter Redirect URIs https://alxwll.github.io/Abostapel/ eintragen.
const CONFIG = {
  dropboxKey: 'gtkk33vd02ks60p',
  dropboxFile: '/Abostapel.json'
};
