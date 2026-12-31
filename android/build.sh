#!/bin/bash
# Baut und signiert die APK ohne Android Studio und ohne Google-Downloads.
# Pakete (Ubuntu): aapt apksigner zipalign dalvik-exchange, dazu JDK 17 oder neuer.
# Aufruf: KEYSTORE=/pfad/abostapel.keystore KEYPASS_FILE=/pfad/passwort.txt ./build.sh ausgabe.apk
# Der Schlüssel liegt absichtlich nicht im Repo. Ohne ihn lässt sich die installierte App nicht aktualisieren.
# Kein Lambda im Java-Code: dalvik-exchange kennt sie nicht.
set -euo pipefail
cd "$(dirname "$0")"
OUT=$(realpath -m "$1"); W=$(mktemp -d); SDK=${SDK:-$HOME/.cache/abostapel/android-34.jar}
if [ ! -f "$SDK" ]; then
  mkdir -p "$(dirname "$SDK")"
  curl -fsS -o "$SDK.part" https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
  mv "$SDK.part" "$SDK"
fi
mkdir -p "$W/gen" "$W/classes"
aapt package -f -M AndroidManifest.xml -S res -I "$SDK" -J "$W/gen" -F "$W/raw.apk"
javac -nowarn --release 8 -Xlint:-options -cp "$SDK" -d "$W/classes" $(find src "$W/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$W/classes.dex" "$W/classes"
(cd "$W" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$W/raw.apk" "$W/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass "file:$KEYPASS_FILE" --out "$OUT" "$W/aligned.apk"
apksigner verify --verbose "$OUT" | head -4
rm -rf "$W"
