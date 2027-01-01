"""Android vector equivalent of site/wobot/icon.svg for the phone and watch."""
from pathlib import Path
from shutil import copyfile

BACKGROUND = '#20282a'
# Cut out the visor so the same alpha mask also works for themed icons.
ROBOT = """
        <path android:strokeColor="#b5e6c8" android:strokeWidth="3" android:pathData="M32 11v10"/>
        <path android:fillColor="#ee986c" android:pathData="M28 11a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z"/>
        <path android:fillColor="#b5e6c8" android:fillType="evenOdd"
            android:pathData="M18 19h28v3h5v4h3v16h-3v5h-5v3H31l-10 7v-7h-4v-3h-4v-5h-3V26h3v-4h5z
                              M24 25h16a8 8 0 0 1 8 8v2a8 8 0 0 1 -8 8H24a8 8 0 0 1 -8 -8v-2a8 8 0 0 1 8 -8z"/>
        <path android:strokeColor="#ffffff" android:strokeLineCap="round" android:strokeWidth="4"
            android:pathData="M25 31v5m14-5v5"/>"""


def vector(adaptive):
    # Android shows the central 72dp of a 108dp layer. Keep the store's 64-unit
    # artwork centered in that window, and let the launcher mask the background.
    size, viewport, inset = (108, 96, 16) if adaptive else (48, 64, 0)
    background = '' if adaptive else f"""
    <path android:fillColor="{BACKGROUND}"
        android:pathData="M14 0h36a14 14 0 0 1 14 14v36a14 14 0 0 1 -14 14H14a14 14 0 0 1 -14 -14V14a14 14 0 0 1 14 -14z"/>"""
    return f"""<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="{size}dp" android:height="{size}dp"
    android:viewportWidth="{viewport}" android:viewportHeight="{viewport}">{background}
    <group android:rotation="-6" android:pivotX="32" android:pivotY="32"
        android:translateX="{inset}" android:translateY="{inset}">{ROBOT}
    </group>
</vector>
"""


def install_launcher(res, phone):
    # Keep the resource ID used by the phone service, recorder and watch.
    copyfile(Path(__file__).with_name('ic_stat_wobot.xml'), res / 'drawable/ic_stat_freefall.xml')
    (res / 'drawable/ic_launcher_foreground.xml').write_text(vector(adaptive=True))
    background = res / 'drawable/ic_launcher_background.xml'
    background.write_text(background.read_text().replace('#F8FAFD', BACKGROUND))
    folder = 'mipmap-anydpi-v26' if phone else 'mipmap-anydpi'
    icon = res / folder / 'ic_launcher.xml'
    icon.write_text(icon.read_text().replace('@drawable/ic_stat_freefall', '@drawable/ic_launcher_foreground'))
    if phone:  # Android 7 predates adaptive icons.
        legacy = res / 'mipmap-anydpi/ic_launcher.xml'
        legacy.parent.mkdir(exist_ok=True)
        legacy.write_text(vector(adaptive=False))
        # Some APK viewers read the bitmap directly, ignoring the anydpi vector.
        copyfile(Path(__file__).with_name('ic_launcher.png'), res / 'mipmap-xxxhdpi/ic_launcher.png')
